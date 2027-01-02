const DEFAULT_LIMIT = 10;
const HARD_MAX_LIMIT = 25;

function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("now must be a valid timestamp.");
  }
  return date.toISOString();
}

function validIsoTimestamp(value) {
  return typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
}

function validateLimit(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > HARD_MAX_LIMIT) {
    throw new Error("limit must be between 1 and 25.");
  }
  return value;
}

function validCandidate(row) {
  return Boolean(row &&
    Number.isSafeInteger(row.task_id) && row.task_id > 0 &&
    typeof row.agent_id === "string" && row.agent_id.length > 0 &&
    Number.isSafeInteger(row.lease_generation) && row.lease_generation >= 0 &&
    row.agent_id.length <= 128 && row.agent_id.trim() === row.agent_id &&
    ((row.status === "processing" && row.recovery_state === "ready" && row.candidate_reason === "expired_lease" && row.lease_generation > 0) ||
      (row.status === "queued" && row.recovery_state === "retry_wait" && row.candidate_reason === "retry_due")) &&
    Number.isSafeInteger(row.priority) && row.priority >= 1 && row.priority <= 10 &&
    typeof row.created_at === "string" && row.created_at.length > 0 && row.created_at.length <= 64 &&
    validIsoTimestamp(row.due_at));
}

/**
 * Read-only, bounded discovery of durable tasks that may need recovery.
 * This function never mutates rows, returns lease credentials or task payloads,
 * and never invokes the recovery coordinator or executor.
 */
export async function scanDurableTaskRecoveryCandidates({
  db,
  now = Date.now(),
  limit = DEFAULT_LIMIT
} = {}) {
  validateDatabase(db);
  const nowIso = normalizeNow(now);
  const safeLimit = validateLimit(limit);

  const result = await db.prepare(`
    SELECT
      task_id,
      agent_id,
      status,
      recovery_state,
      lease_generation,
      candidate_reason,
      priority,
      created_at,
      due_at
    FROM (
      SELECT
        id AS task_id,
        agent_role AS agent_id,
        status,
        recovery_state,
        lease_generation,
        'expired_lease' AS candidate_reason,
        priority,
        created_at,
        lease_expires_at AS due_at
      FROM agent_tasks
      WHERE status = 'processing'
        AND recovery_state = 'ready'
        AND lease_token IS NOT NULL
        AND length(lease_token) BETWEEN 16 AND 128
        AND lease_generation > 0
        AND lease_expires_at IS NOT NULL
        AND lease_expires_at <= ?

      UNION ALL

      SELECT
        id AS task_id,
        agent_role AS agent_id,
        status,
        recovery_state,
        lease_generation,
        'retry_due' AS candidate_reason,
        priority,
        created_at,
        next_attempt_at AS due_at
      FROM agent_tasks
      WHERE status = 'queued'
        AND recovery_state = 'retry_wait'
        AND next_attempt_at IS NOT NULL
        AND next_attempt_at <= ?
    )
    ORDER BY priority DESC, created_at ASC, task_id ASC
    LIMIT ?
  `).bind(nowIso, nowIso, safeLimit + 1).all();

  const rows = result?.results;
  if (!Array.isArray(rows) || !rows.every(validCandidate)) {
    throw new Error("Recovery candidate query returned invalid data.");
  }

  const hasMore = rows.length > safeLimit;
  return {
    observedAt: nowIso,
    source: ["agent_tasks"],
    readOnly: true,
    limit: safeLimit,
    count: Math.min(rows.length, safeLimit),
    hasMore,
    candidates: rows.slice(0, safeLimit).map(row => ({
      taskId: row.task_id,
      agentId: row.agent_id,
      status: row.status,
      recoveryState: row.recovery_state,
      leaseGeneration: row.lease_generation,
      reason: row.candidate_reason,
      priority: row.priority,
      createdAt: row.created_at,
      dueAt: row.due_at
    }))
  };
}
