const DEFAULT_MAX_BATCH_SIZE = 10;
const HARD_MAX_BATCH_SIZE = 25;

function positiveTaskId(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error("candidate taskId must be a positive integer.");
  }
  return value;
}

function requiredAgentId(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 128) {
    throw new Error("candidate agentId must be non-empty text of at most 128 characters.");
  }
  return value.trim();
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("now must be a valid timestamp.");
  }
  return date.toISOString();
}

function isDue(value, nowIso) {
  if (typeof value !== "string" || !value.trim()) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp <= Date.parse(nowIso);
}

/**
 * Read-only preflight of an explicitly supplied, bounded recovery candidate set.
 *
 * This validator reads only task identity and recovery timing/status columns.
 * It does not inspect lease credentials, payloads, checkpoints, or side-effect
 * journal details; therefore it never predicts the final classification of an
 * expired processing lease. It never invokes the recovery coordinator,
 * executor, lease store, or any mutation statement.
 */
export async function validateDurableTaskRecoveryDryRun({
  db,
  candidates,
  now = Date.now(),
  maxBatchSize = DEFAULT_MAX_BATCH_SIZE
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
  if (!Array.isArray(candidates)) {
    throw new Error("candidates must be an array.");
  }
  if (!Number.isSafeInteger(maxBatchSize) || maxBatchSize < 1 || maxBatchSize > HARD_MAX_BATCH_SIZE) {
    throw new Error("maxBatchSize must be between 1 and 25.");
  }
  if (candidates.length > maxBatchSize) {
    throw new Error("Dry-run batch exceeds maxBatchSize.");
  }

  const nowIso = normalizeNow(now);
  const normalized = candidates.map(candidate => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new Error("Each dry-run candidate must be an object.");
    }
    return {
      taskId: positiveTaskId(candidate.taskId),
      agentId: requiredAgentId(candidate.agentId)
    };
  });

  const seen = new Set();
  for (const candidate of normalized) {
    if (seen.has(candidate.taskId)) {
      throw new Error("Dry-run batch contains duplicate task IDs.");
    }
    seen.add(candidate.taskId);
  }

  const results = [];
  for (const candidate of normalized) {
    const row = await db.prepare(`
      SELECT id, agent_role, status, recovery_state, next_attempt_at, lease_expires_at
      FROM agent_tasks
      WHERE id = ?
      LIMIT 1
    `).bind(candidate.taskId).first();

    if (!row) {
      results.push({ ...candidate, decision: "skip", reason: "task_not_found" });
      continue;
    }
    if (row.id !== candidate.taskId || row.agent_role !== candidate.agentId) {
      results.push({ ...candidate, decision: "skip", reason: "task_identity_mismatch" });
      continue;
    }

    if (row.status === "processing") {
      if (!isDue(row.lease_expires_at, nowIso)) {
        results.push({ ...candidate, decision: "skip", reason: "lease_not_expired" });
      } else {
        results.push({
          ...candidate,
          decision: "requires_recovery_classification",
          reason: "expired_lease_requires_side_effect_journal_and_retry_policy"
        });
      }
      continue;
    }

    if (row.status === "queued" && row.recovery_state === "retry_wait") {
      if (!isDue(row.next_attempt_at, nowIso)) {
        results.push({ ...candidate, decision: "defer", reason: "retry_not_due" });
      } else {
        results.push({
          ...candidate,
          decision: "eligible_for_executor_preflight",
          reason: "due_retry_still_requires_allowlist_and_authorization_checks"
        });
      }
      continue;
    }

    results.push({
      ...candidate,
      decision: "skip",
      reason: row.status === "failed" && row.recovery_state === "awaiting_reconciliation"
        ? "reconciliation_required"
        : "task_not_recovery_eligible"
    });
  }

  return {
    mode: "dry_run",
    observedAt: nowIso,
    candidateCount: results.length,
    maxBatchSize,
    results,
    databaseMutations: false,
    coordinatorInvoked: false,
    executorInvoked: false,
    automaticTriggerEnabled: false
  };
}
