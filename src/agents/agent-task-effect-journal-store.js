const EFFECT_STATES = new Set([
  "prepared", "dispatching", "applied", "not_applied",
  "unknown", "reconciled_applied", "reconciled_not_applied"
]);
const ALLOWED_TRANSITIONS = {
  prepared: new Set(["dispatching", "not_applied"]),
  dispatching: new Set(["applied", "not_applied", "unknown"]),
  unknown: new Set(["reconciled_applied", "reconciled_not_applied"])
};

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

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

function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return value;
}

function normalizeTimestamp(value, field = "now") {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`${field} must be a valid timestamp.`);
  }
  return date.toISOString();
}

function normalizeEffect(row) {
  if (!row) return null;
  return {
    id: row.id,
    taskId: row.task_id,
    operationKey: row.operation_key,
    operationType: row.operation_type,
    requestFingerprint: row.request_fingerprint,
    provider: row.provider,
    providerOperationId: row.provider_operation_id,
    attemptGeneration: row.attempt_generation,
    lastLeaseGeneration: row.last_lease_generation,
    state: row.state,
    correlationId: row.correlation_id,
    errorClass: row.error_class,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at
  };
}

const EFFECT_COLUMNS = `
  id, task_id, operation_key, operation_type, request_fingerprint,
  provider, provider_operation_id, attempt_generation, last_lease_generation, state,
  correlation_id, error_class, created_at, updated_at, resolved_at
`;

export async function prepareAgentTaskEffect({
  db, taskId, operationKey, operationType, requestFingerprint,
  attemptGeneration, leaseToken, provider = null, correlationId = null, now = Date.now()
} = {}) {
  validateDatabase(db);
  positiveInteger(taskId, "taskId");
  positiveInteger(attemptGeneration, "attemptGeneration");
  const token = requiredText(leaseToken, "leaseToken", 128);
  if (token.length < 16) throw new Error("leaseToken must contain at least 16 characters.");
  const key = requiredText(operationKey, "operationKey", 256);
  const type = requiredText(operationType, "operationType", 80);
  if (typeof requestFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(requestFingerprint)) {
    throw new Error("requestFingerprint must be a lowercase SHA-256 hex digest.");
  }
  const safeProvider = provider == null ? null : requiredText(provider, "provider", 80);
  const safeCorrelationId = correlationId == null ? null : requiredText(correlationId, "correlationId", 128);
  const at = normalizeTimestamp(now);

  const insertResult = await db.prepare(`
    INSERT INTO agent_task_effects (
      task_id, operation_key, operation_type, request_fingerprint,
      provider, attempt_generation, last_lease_generation, state, correlation_id, created_at, updated_at
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, 'prepared', ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM agent_tasks
      WHERE id = ? AND status = 'processing'
        AND lease_token = ? AND lease_generation = ?
        AND lease_expires_at > ?
    )
    ON CONFLICT(task_id, operation_key) DO NOTHING
  `).bind(
    taskId, key, type, requestFingerprint, safeProvider,
    attemptGeneration, attemptGeneration, safeCorrelationId, at, at,
    taskId, token, attemptGeneration, at
  ).run();

  const row = await db.prepare(`
    SELECT ${EFFECT_COLUMNS}
    FROM agent_task_effects
    WHERE task_id = ? AND operation_key = ?
    LIMIT 1
  `).bind(taskId, key).first();

  if (!row) throw new Error("Effect preparation did not produce a durable record.");
  if (row.operation_type !== type || row.request_fingerprint !== requestFingerprint) {
    throw new Error("Effect identity conflict: operation key already exists with a different request.");
  }
  if (row.attempt_generation > attemptGeneration || row.last_lease_generation > attemptGeneration) {
    throw new Error("Effect belongs to a newer lease generation and cannot be adopted by this worker.");
  }
  return { created: Number(insertResult?.meta?.changes ?? 0) === 1, effect: normalizeEffect(row) };
}

export async function transitionAgentTaskEffect({
  db, taskId, effectId, leaseToken, leaseGeneration,
  expectedState, nextState, providerOperationId = null,
  errorClass = null, now = Date.now()
} = {}) {
  validateDatabase(db);
  positiveInteger(taskId, "taskId");
  positiveInteger(effectId, "effectId");
  positiveInteger(leaseGeneration, "leaseGeneration");
  const token = requiredText(leaseToken, "leaseToken", 128);
  if (token.length < 16) throw new Error("leaseToken must contain at least 16 characters.");
  if (!EFFECT_STATES.has(expectedState) || !EFFECT_STATES.has(nextState)) {
    throw new Error("Effect state is invalid.");
  }
  if (!ALLOWED_TRANSITIONS[expectedState]?.has(nextState)) {
    return { transitioned: false, reason: "invalid_transition" };
  }
  const providerId = providerOperationId == null ? null : requiredText(providerOperationId, "providerOperationId", 256);
  const safeErrorClass = errorClass == null ? null : requiredText(errorClass, "errorClass", 80);
  const at = normalizeTimestamp(now);
  const resolvedAt = ["applied", "not_applied", "unknown", "reconciled_applied", "reconciled_not_applied"].includes(nextState)
    ? at : null;

  const result = await db.prepare(`
    UPDATE agent_task_effects
    SET state = ?, provider_operation_id = COALESCE(?, provider_operation_id),
        error_class = ?, updated_at = ?, resolved_at = ?, last_lease_generation = ?
    WHERE id = ? AND task_id = ? AND state = ?
      AND attempt_generation <= ? AND last_lease_generation <= ?
      AND EXISTS (
        SELECT 1 FROM agent_tasks
        WHERE agent_tasks.id = agent_task_effects.task_id
          AND agent_tasks.status = 'processing'
          AND agent_tasks.lease_token = ?
          AND agent_tasks.lease_generation = ?
          AND agent_tasks.lease_expires_at > ?
      )
  `).bind(
    nextState, providerId, safeErrorClass, at, resolvedAt, leaseGeneration,
    effectId, taskId, expectedState, leaseGeneration, leaseGeneration,
    token, leaseGeneration, at
  ).run();

  if (Number(result?.meta?.changes ?? 0) !== 1) {
    return { transitioned: false, reason: "effect_or_lease_changed" };
  }
  const row = await db.prepare(`
    SELECT ${EFFECT_COLUMNS} FROM agent_task_effects
    WHERE id = ? AND task_id = ? LIMIT 1
  `).bind(effectId, taskId).first();
  return { transitioned: true, effect: normalizeEffect(row) };
}

export async function getAgentTaskEffect({ db, taskId, operationKey } = {}) {
  validateDatabase(db);
  positiveInteger(taskId, "taskId");
  const key = requiredText(operationKey, "operationKey", 256);
  const row = await db.prepare(`
    SELECT ${EFFECT_COLUMNS} FROM agent_task_effects
    WHERE task_id = ? AND operation_key = ? LIMIT 1
  `).bind(taskId, key).first();
  return normalizeEffect(row);
}

export async function listAgentTaskEffects({ db, taskId } = {}) {
  validateDatabase(db);
  positiveInteger(taskId, "taskId");
  const result = await db.prepare(`
    SELECT ${EFFECT_COLUMNS} FROM agent_task_effects
    WHERE task_id = ? ORDER BY id ASC
  `).bind(taskId).all();
  return (result?.results ?? []).map(normalizeEffect);
}
