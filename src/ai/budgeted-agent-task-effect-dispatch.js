import {
  createAgentTaskProviderEffectIdentity
} from "../agents/agent-task-effect-identity.js";
import {
  dispatchJournaledAgentTaskEffect
} from "../agents/agent-task-effect-dispatch.js";
import {
  reserveAIBudgetForEffect,
  completeAIBudgetReservation,
  releaseAIBudgetReservation
} from "./budget-manager.js";

function safeCost(value) {
  if (value === null || value === undefined || value === "") {
    throw new Error("A valid non-negative actual AI cost is required.");
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("A valid non-negative actual AI cost is required.");
  }
  return Number(amount.toFixed(10));
}

async function deriveBudgetRequestKey(taskId, operationKey, cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("Web Crypto SHA-256 is required for a stable budget request key.");
  }
  const digest = await cryptoProvider.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(operationKey)
  );
  const hex = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `effect:v1:${taskId}:${hex}`;
}

/**
 * Coordinates one durable provider effect with an idempotent AI budget
 * reservation. The caller supplies a trusted usage recorder; no provider is
 * called until both the reservation and journal dispatch transition succeed.
 */
export async function dispatchBudgetedJournaledAgentTaskEffect({
  db,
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
  estimatedCostUsd,
  projectId = null,
  characterId = null,
  recordUsage,
  getProviderOperationId = () => null,
  isDefinitelyNotApplied = () => false,
  signal
} = {}) {
  if (typeof recordUsage !== "function") {
    throw new Error("A trusted AI usage recorder is required.");
  }

  const identity = await createAgentTaskProviderEffectIdentity({
    taskId,
    stage,
    purpose,
    request: requestIdentity
  });
  const budgetRequestKey = await deriveBudgetRequestKey(
    taskId,
    identity.operationKey
  );

  let reservation = null;
  let actualCostUsd = null;
  let exceededReservation = null;
  const dispatch = await dispatchJournaledAgentTaskEffect({
    effects,
    taskId,
    stage,
    purpose,
    operationType,
    requestIdentity,
    provider,
    correlationId,
    request,
    invoke,
    getProviderOperationId,
    isDefinitelyNotApplied,
    signal,
    beforeDispatch: async () => {
      reservation = await reserveAIBudgetForEffect({
        db,
        requestKey: budgetRequestKey,
        estimatedCostUsd,
        taskId,
        projectId,
        characterId
      });
      if (!reservation.allowed || reservation.reserved !== true) {
        throw new Error(
          `AI provider dispatch blocked by budget reservation: ${reservation.reason ?? "reservation_unavailable"}`
        );
      }
      return reservation;
    },
    onNotDispatched: async ({ dispatchMetadata }) => {
      const active = dispatchMetadata ?? reservation;
      if (!active) return;
      const released = await releaseAIBudgetReservation({
        db,
        requestKey: budgetRequestKey
      });
      if (Number(released?.released ?? 0) !== active.budgetsReserved) {
        throw new Error("Pre-dispatch budget release requires reconciliation.");
      }
    },
    onNotApplied: async ({ dispatchMetadata }) => {
      const active = dispatchMetadata ?? reservation;
      if (!active) throw new Error("Budget reservation identity is unavailable.");
      const released = await releaseAIBudgetReservation({
        db,
        requestKey: budgetRequestKey
      });
      if (Number(released?.released ?? 0) !== active.budgetsReserved) {
        throw new Error("Not-applied budget release requires reconciliation.");
      }
    },
    beforeMarkApplied: async ({ response, dispatchMetadata }) => {
      const active = dispatchMetadata ?? reservation;
      if (!active) throw new Error("Budget reservation identity is unavailable.");
      const usage = await recordUsage({
        response,
        taskId,
        projectId,
        characterId,
        operationKey: identity.operationKey,
        requestFingerprint: identity.requestFingerprint
      });
      if (!usage || usage.saved !== true) {
        throw new Error("AI usage record was not durably saved.");
      }
      actualCostUsd = safeCost(usage.estimated_cost_usd);
      exceededReservation = actualCostUsd > active.reservedAmountUsd;
      const settlement = await completeAIBudgetReservation({
        db,
        requestKey: budgetRequestKey,
        actualCostUsd
      });
      if (
        settlement?.settled !== true ||
        Number(settlement.updated) !== active.budgetsReserved
      ) {
        throw new Error("AI budget settlement is incomplete.");
      }
    }
  });

  return {
    ...dispatch,
    budget_record: {
      requestKey: budgetRequestKey,
      reservedAmountUsd: reservation?.reservedAmountUsd ?? null,
      budgetsReserved: reservation?.budgetsReserved ?? 0,
      idempotentReservation: reservation?.idempotent === true,
      settled: dispatch.outcome === "applied" ? true : null,
      actualCostUsd,
      exceededReservation,
      successAllowed: dispatch.outcome === "applied" ? exceededReservation === false : null
    }
  };
}
