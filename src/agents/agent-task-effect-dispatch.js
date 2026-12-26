import {
  createAgentTaskProviderEffectIdentity
} from "./agent-task-effect-identity.js";

const OPERATION_TYPE_MAX_LENGTH = 80;

function requiredText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required.`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum length.`);
  }
  return normalized;
}

function safeErrorClass(error) {
  const name = typeof error?.name === "string" ? error.name : "provider_error";
  return /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(name) ? name : "provider_error";
}

export class AgentTaskEffectDispatchError extends Error {
  constructor(message, { operationKey, outcome, journalTransitioned = false } = {}) {
    super(message);
    this.name = "AgentTaskEffectDispatchError";
    this.operationKey = operationKey;
    this.outcome = outcome;
    this.journalTransitioned = journalTransitioned;
  }
}

/**
 * Dispatches one provider operation only after its deterministic identity and
 * dispatch intent have been durably recorded by the executor-owned journal.
 *
 * requestIdentity contains only non-secret fields that materially identify
 * the exact provider request. request is the adapter payload and may contain
 * credentials held by the trusted caller; it is never persisted by this helper.
 */
export async function dispatchJournaledAgentTaskEffect({
  effects,
  taskId,
  stage,
  purpose,
  operationType,
  requestIdentity,
  provider,
  correlationId = null,
  request,
  invoke,
  getProviderOperationId = () => null,
  isDefinitelyNotApplied = () => false,
  beforeDispatch = null,
  onNotDispatched = null,
  onNotApplied = null,
  beforeMarkApplied = null,
  signal
} = {}) {
  const type = requiredText(operationType, "operationType", OPERATION_TYPE_MAX_LENGTH);
  const providerName = requiredText(provider, "provider", 80);
  if (!effects || typeof effects.prepare !== "function" ||
      typeof effects.beginDispatch !== "function" ||
      typeof effects.markApplied !== "function" ||
      typeof effects.markNotApplied !== "function" ||
      typeof effects.markUnknown !== "function") {
    throw new Error("A complete executor-owned effect journal context is required.");
  }
  if (typeof invoke !== "function") {
    throw new Error("A trusted provider invoke function is required.");
  }
  if (typeof getProviderOperationId !== "function" ||
      typeof isDefinitelyNotApplied !== "function" ||
      (beforeDispatch !== null && typeof beforeDispatch !== "function") ||
      (onNotDispatched !== null && typeof onNotDispatched !== "function") ||
      (onNotApplied !== null && typeof onNotApplied !== "function") ||
      (beforeMarkApplied !== null && typeof beforeMarkApplied !== "function")) {
    throw new Error("Provider result classifiers must be functions.");
  }

  const identity = await createAgentTaskProviderEffectIdentity({
    taskId,
    stage,
    purpose,
    request: requestIdentity
  });
  const key = identity.operationKey;
  const requestFingerprint = identity.requestFingerprint;

  const prepared = await effects.prepare({
    operationKey: key,
    operationType: type,
    requestFingerprint,
    provider: providerName,
    correlationId
  });
  const effect = prepared?.effect;
  if (!effect || !Number.isSafeInteger(effect.id) || effect.id < 1 ||
      typeof effect.state !== "string") {
    throw new Error("Effect journal preparation returned an invalid record.");
  }

  if (effect.state === "applied" || effect.state === "reconciled_applied") {
    return {
      dispatched: false,
      outcome: "already_applied",
      operationKey: key,
      requestFingerprint,
      effect
    };
  }
  if (effect.state !== "prepared") {
    throw new AgentTaskEffectDispatchError(
      "Provider dispatch is blocked because the existing effect is not in a safe prepared state.",
      { operationKey: key, outcome: "requires_reconciliation" }
    );
  }

  let dispatchMetadata = null;
  if (beforeDispatch) {
    dispatchMetadata = await beforeDispatch({
      effect,
      operationKey: key,
      requestFingerprint,
      provider: providerName
    });
  }

  const dispatch = await effects.beginDispatch({ effectId: effect.id });
  if (dispatch?.transitioned !== true) {
    if (onNotDispatched) {
      await onNotDispatched({ effect, dispatchMetadata, operationKey: key });
    }
    throw new AgentTaskEffectDispatchError(
      "Provider dispatch was not started because the durable dispatch transition was not confirmed.",
      { operationKey: key, outcome: "not_dispatched" }
    );
  }

  let response;
  try {
    response = await invoke({
      request,
      idempotencyKey: key,
      requestFingerprint,
      provider: providerName,
      correlationId,
      signal
    });
  } catch (error) {
    let definitelyNotApplied = false;
    try {
      definitelyNotApplied = isDefinitelyNotApplied(error) === true;
    } catch {
      definitelyNotApplied = false;
    }

    let transition;
    try {
      transition = definitelyNotApplied
        ? await effects.markNotApplied({
            effectId: effect.id,
            errorClass: safeErrorClass(error)
          })
        : await effects.markUnknown({
            effectId: effect.id,
            errorClass: safeErrorClass(error)
          });
    } catch {
      transition = null;
    }

    const confirmedNotApplied = definitelyNotApplied && transition?.transitioned === true;
    if (confirmedNotApplied && onNotApplied) {
      try {
        await onNotApplied({ effect, dispatchMetadata, operationKey: key, error });
      } catch {
        throw new AgentTaskEffectDispatchError(
          "Provider was not applied, but budget release requires reconciliation.",
          { operationKey: key, outcome: "not_applied_release_pending", journalTransitioned: true }
        );
      }
    }
    throw new AgentTaskEffectDispatchError(
      confirmedNotApplied
        ? "Provider operation failed with an authoritative not-applied result."
        : "Provider operation outcome is ambiguous and requires reconciliation.",
      {
        operationKey: key,
        outcome: confirmedNotApplied ? "not_applied" : "unknown",
        journalTransitioned: transition?.transitioned === true
      }
    );
  }

  let providerOperationId = null;
  try {
    const candidate = getProviderOperationId(response);
    if (candidate != null) {
      providerOperationId = requiredText(candidate, "providerOperationId", 256);
    }
  } catch {
    providerOperationId = null;
  }

  if (beforeMarkApplied) {
    try {
      await beforeMarkApplied({
        effect,
        dispatchMetadata,
        operationKey: key,
        requestFingerprint,
        response,
        providerOperationId
      });
    } catch {
      let transition = null;
      try {
        transition = await effects.markUnknown({
          effectId: effect.id,
          errorClass: "response_finalization_pending"
        });
      } catch {
        transition = null;
      }
      throw new AgentTaskEffectDispatchError(
        "Provider response was received but budget and usage finalization is incomplete; reconciliation is required.",
        { operationKey: key, outcome: "response_finalization_pending", journalTransitioned: transition?.transitioned === true }
      );
    }
  }

  const applied = await effects.markApplied({
    effectId: effect.id,
    providerOperationId
  });
  if (applied?.transitioned !== true) {
    throw new AgentTaskEffectDispatchError(
      "Provider response was received but durable confirmation was not recorded; reconciliation is required.",
      { operationKey: key, outcome: "confirmation_pending" }
    );
  }

  return {
    dispatched: true,
    outcome: "applied",
    operationKey: key,
    requestFingerprint,
    providerOperationId,
    response
  };
}
