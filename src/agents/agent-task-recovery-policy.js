const MAX_IDEMPOTENCY_KEY_LENGTH = 256;

function requireText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required.`);
  }

  const normalized = value.trim();

  if (normalized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum length.`);
  }

  return normalized;
}

function normalizeJsonValue(value, path, ancestors) {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`${path} must contain only finite numbers.`);
    }

    return value;
  }

  if (typeof value !== "object") {
    throw new Error(`${path} contains a non-JSON value.`);
  }

  if (ancestors.has(value)) {
    throw new Error(`${path} must not contain circular references.`);
  }

  ancestors.add(value);

  let normalized;

  if (Array.isArray(value)) {
    normalized = Array.from({ length: value.length }, (_, index) => {
      if (!Object.hasOwn(value, index)) {
        throw new Error(`${path} must not contain sparse array entries.`);
      }

      return normalizeJsonValue(value[index], `${path}[${index}]`, ancestors);
    });
  } else {
    const prototype = Object.getPrototypeOf(value);

    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(`${path} must contain plain JSON objects.`);
    }

    normalized = Object.create(null);

    for (const key of Object.keys(value).sort()) {
      normalized[key] = normalizeJsonValue(
        value[key],
        `${path}.${key}`,
        ancestors
      );
    }
  }

  ancestors.delete(value);
  return normalized;
}

export function canonicalizeTaskRequest({
  agentId,
  taskType,
  inputData,
  projectId = null,
  characterId = null,
  contentId = null
} = {}) {
  const request = {
    agentId: requireText(agentId, "agentId"),
    taskType: requireText(taskType, "taskType"),
    projectId,
    characterId,
    contentId,
    inputData
  };

  for (const field of ["projectId", "characterId", "contentId"]) {
    const value = request[field];

    if (
      value !== null &&
      (!Number.isSafeInteger(value) || value < 1)
    ) {
      throw new Error(`${field} must be null or a positive integer.`);
    }
  }

  if (
    !inputData ||
    typeof inputData !== "object" ||
    Array.isArray(inputData)
  ) {
    throw new Error("inputData must be a JSON object.");
  }

  const normalized = normalizeJsonValue(
    request,
    "request",
    new Set()
  );

  return JSON.stringify(normalized);
}

export async function createTaskRequestFingerprint(
  request,
  cryptoProvider = globalThis.crypto
) {
  const canonicalRequest = canonicalizeTaskRequest(request);

  if (
    !cryptoProvider?.subtle ||
    typeof cryptoProvider.subtle.digest !== "function"
  ) {
    throw new Error("A Web Crypto SHA-256 implementation is required.");
  }

  const bytes = new TextEncoder().encode(canonicalRequest);
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function buildChildTaskIdempotencyKey({
  parentTaskId,
  stageKey,
  childAgentRole,
  childTaskType,
  contractVersion = "1"
} = {}) {
  if (!Number.isSafeInteger(parentTaskId) || parentTaskId < 1) {
    throw new Error("parentTaskId must be a positive integer.");
  }

  const parts = [
    "child",
    "v1",
    String(parentTaskId),
    requireText(stageKey, "stageKey", 128),
    requireText(childAgentRole, "childAgentRole", 128),
    requireText(childTaskType, "childTaskType", 128),
    requireText(contractVersion, "contractVersion", 64)
  ];

  const key = parts.map(part => encodeURIComponent(part)).join(":");

  if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new Error("Derived child idempotency key exceeds 256 characters.");
  }

  return key;
}

export function isCurrentTaskLease({
  storedLeaseToken,
  storedLeaseGeneration,
  storedLeaseExpiresAt,
  presentedLeaseToken,
  presentedLeaseGeneration,
  now = Date.now()
} = {}) {
  if (
    typeof storedLeaseToken !== "string" ||
    !storedLeaseToken ||
    typeof presentedLeaseToken !== "string" ||
    !presentedLeaseToken ||
    storedLeaseToken !== presentedLeaseToken
  ) {
    return false;
  }

  if (
    !Number.isSafeInteger(storedLeaseGeneration) ||
    storedLeaseGeneration < 1 ||
    !Number.isSafeInteger(presentedLeaseGeneration) ||
    presentedLeaseGeneration !== storedLeaseGeneration
  ) {
    return false;
  }

  const expiry = typeof storedLeaseExpiresAt === "number"
    ? storedLeaseExpiresAt
    : Date.parse(storedLeaseExpiresAt);

  return Number.isFinite(expiry) && Number.isFinite(now) && expiry > now;
}

export function calculateRetryDelayMs({
  attempt,
  baseDelayMs = 1000,
  maxDelayMs = 300000,
  random = Math.random
} = {}) {
  if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > 30) {
    throw new Error("attempt must be an integer from 1 to 30.");
  }

  if (
    !Number.isSafeInteger(baseDelayMs) ||
    baseDelayMs < 1 ||
    !Number.isSafeInteger(maxDelayMs) ||
    maxDelayMs < baseDelayMs
  ) {
    throw new Error("Retry delay bounds are invalid.");
  }

  const randomValue = random();

  if (
    typeof randomValue !== "number" ||
    !Number.isFinite(randomValue) ||
    randomValue < 0 ||
    randomValue >= 1
  ) {
    throw new Error("random must return a number from 0 inclusive to 1 exclusive.");
  }

  const exponentialCap = Math.min(
    maxDelayMs,
    baseDelayMs * (2 ** (attempt - 1))
  );

  return Math.floor(exponentialCap * randomValue);
}

export function classifyTaskFailure({
  kind,
  sideEffectOutcome = "none"
} = {}) {
  const allowedOutcomes = new Set([
    "none",
    "not_started",
    "not_applied",
    "idempotent",
    "unknown",
    "applied"
  ]);

  if (!allowedOutcomes.has(sideEffectOutcome)) {
    throw new Error("sideEffectOutcome is invalid.");
  }

  if (kind === "permanent") {
    return {
      recoveryState: "dead_letter",
      retryAllowed: false,
      reconciliationRequired: false
    };
  }

  if (kind === "transient") {
    const safeToRetry = [
      "none",
      "not_started",
      "not_applied",
      "idempotent"
    ].includes(sideEffectOutcome);

    return {
      recoveryState: safeToRetry ? "retry_wait" : "awaiting_reconciliation",
      retryAllowed: safeToRetry,
      reconciliationRequired: !safeToRetry
    };
  }

  if (kind === "policy_blocked" || kind === "budget_blocked") {
    return {
      recoveryState: "awaiting_reconciliation",
      retryAllowed: false,
      reconciliationRequired: true
    };
  }

  throw new Error("kind is not a supported task failure category.");
}


/**
 * Classifies an expired processing lease without mutating persistence.
 * Reclaim is permitted only when the previous attempt's side-effect outcome
 * is explicitly known to be safe. Ambiguous outcomes require reconciliation.
 */
export function classifyExpiredTaskLease({
  status,
  leaseExpiresAt,
  now = Date.now(),
  sideEffectOutcome,
  attempts,
  maxAttempts
} = {}) {
  if (status !== "processing") {
    throw new Error("Only processing tasks can have an expired lease.");
  }

  const expiry = typeof leaseExpiresAt === "number"
    ? leaseExpiresAt
    : Date.parse(leaseExpiresAt);
  const currentTime = typeof now === "number" ? now : Date.parse(now);

  if (!Number.isFinite(expiry) || !Number.isFinite(currentTime)) {
    throw new Error("Lease expiry and current time must be valid timestamps.");
  }

  if (expiry > currentTime) {
    return { decision: "lease_active", reclaimAllowed: false };
  }

  if (!Number.isSafeInteger(attempts) || attempts < 1) {
    throw new Error("attempts must be a positive integer.");
  }
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("maxAttempts must be a positive integer.");
  }
  if (typeof sideEffectOutcome !== "string" || !sideEffectOutcome.trim()) {
    throw new Error("sideEffectOutcome must be explicitly provided.");
  }

  const classification = classifyTaskFailure({
    kind: "transient",
    sideEffectOutcome
  });

  if (!classification.retryAllowed) {
    return {
      decision: "awaiting_reconciliation",
      reclaimAllowed: false,
      reconciliationRequired: true
    };
  }

  if (attempts >= maxAttempts) {
    return {
      decision: "dead_letter",
      reclaimAllowed: false,
      reconciliationRequired: false
    };
  }

  return {
    decision: "reclaim_ready",
    reclaimAllowed: true,
    reconciliationRequired: false
  };
}
