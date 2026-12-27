const MAX_AGENT_ID_LENGTH = 128;
const DECISIONS = new Set(["reclaim_ready", "awaiting_reconciliation", "dead_letter"]);
const REASONS = new Set([
  "task_not_found", "task_identity_mismatch", "lease_not_expired",
  "expired_lease_requires_side_effect_journal_and_retry_policy",
  "due_retry_still_requires_allowlist_and_authorization_checks",
  "retry_not_due", "reconciliation_required", "task_not_recovery_eligible",
  "recovery_failed_closed", "executor_failed_closed",
  "task_not_found_or_agent_mismatch", "lease_active",
  "lease_changed_or_already_recovered", "unspecified"
]);

function positiveInteger(value, field, minimum = 1) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(field + " must be a valid integer.");
  }
  return value;
}

function requiredText(value, field, maxLength = MAX_AGENT_ID_LENGTH) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new Error(field + " is invalid.");
  }
  return value.trim();
}

function isoTimestamp(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error(field + " must be a valid timestamp.");
  }
  const normalized = new Date(value).toISOString();
  if (normalized !== value) throw new Error(field + " must be canonical ISO-8601 UTC.");
  return normalized;
}

function validEventId(value) {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

function secureEventId(cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required.");
  }
  const bytes = new Uint8Array(16);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeTransition({ decision, nextAttemptAt, reason } = {}, nowIso) {
  if (!DECISIONS.has(decision)) throw new Error("Unsupported recovery transition decision.");
  if (!REASONS.has(reason)) throw new Error("Recovery transition reason is not allowlisted.");

  if (decision === "reclaim_ready") {
    const next = isoTimestamp(nextAttemptAt, "nextAttemptAt");
    if (Date.parse(next) < Date.parse(nowIso)) {
      throw new Error("Retry transition cannot be scheduled in the past.");
    }
    return {
      status: "queued",
      recoveryState: "retry_wait",
      nextAttemptAt: next,
      completedAt: null,
      errorMessage: "Expired lease safely returned to the retry queue."
    };
  }

  if (nextAttemptAt !== null && nextAttemptAt !== undefined) {
    throw new Error("Terminal recovery transitions cannot schedule a retry.");
  }
  return {
    status: "failed",
    recoveryState: decision,
    nextAttemptAt: null,
    completedAt: nowIso,
    errorMessage: decision === "awaiting_reconciliation"
      ? "Expired lease has an ambiguous side-effect outcome; manual reconciliation required."
      : "Expired lease exhausted the configured retry budget."
  };
}

/**
 * Atomically commits one expired-lease state transition and its privacy-minimized
 * recovery audit row using D1 batch transaction semantics.
 *
 * For ambiguous recovery, dispatching effect rows are normalized to unknown in
 * the same transaction, after the task has been fenced and before the audit is
 * committed. This preserves the journal's explicit unresolved state across restart.
 *
 * This primitive is deliberately not wired to the recovery coordinator,
 * HTTP routes, Queue, Cron, or Worker entrypoints. It performs no task execution.
 */
export async function commitExpiredLeaseRecoveryWithAudit({
  db,
  expected,
  transition,
  now = new Date().toISOString(),
  eventIdFactory = () => secureEventId()
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }
  if (!expected || typeof expected !== "object" || Array.isArray(expected)) {
    throw new Error("A fenced expected lease identity is required.");
  }

  const taskId = positiveInteger(expected.taskId, "taskId");
  const agentId = requiredText(expected.agentId, "agentId");
  const leaseToken = requiredText(expected.leaseToken, "leaseToken", 128);
  if (leaseToken.length < 16) throw new Error("leaseToken is invalid.");
  const leaseGeneration = positiveInteger(expected.leaseGeneration, "leaseGeneration");
  const attempts = positiveInteger(expected.attempts, "attempts");
  const leaseExpiresAt = isoTimestamp(expected.leaseExpiresAt, "leaseExpiresAt");
  const nowIso = isoTimestamp(
    now instanceof Date ? now.toISOString() : now,
    "now"
  );
  if (Date.parse(leaseExpiresAt) > Date.parse(nowIso)) {
    throw new Error("Only an expired lease can be transitioned.");
  }

  const normalized = normalizeTransition(transition, nowIso);
  if (typeof eventIdFactory !== "function") throw new Error("A trusted event ID factory is required.");
  const eventId = eventIdFactory();
  if (!validEventId(eventId)) throw new Error("Event ID factory returned an invalid ID.");

  const fencedGeneration = leaseGeneration + 1;
  const statements = [
    db.prepare(`
      UPDATE agent_tasks
      SET status = ?,
        recovery_state = ?,
        next_attempt_at = ?,
        error_message = ?,
        completed_at = ?,
        lease_token = NULL,
        lease_expires_at = NULL,
        heartbeat_at = NULL,
        lease_generation = lease_generation + 1,
        recovery_transition_id = ?
      WHERE id = ?
        AND agent_role = ?
        AND status = 'processing'
        AND recovery_state = 'ready'
        AND lease_token = ?
        AND lease_generation = ?
        AND lease_expires_at = ?
        AND lease_expires_at <= ?
        AND attempts = ?
        AND recovery_transition_id IS NULL
        AND (
          ? = 'awaiting_reconciliation'
          OR NOT EXISTS (
            SELECT 1 FROM agent_task_effects
            WHERE task_id = agent_tasks.id
              AND state IN ('dispatching', 'unknown', 'applied', 'reconciled_applied')
          )
        )
    `).bind(
      normalized.status, normalized.recoveryState, normalized.nextAttemptAt,
      normalized.errorMessage, normalized.completedAt, eventId,
      taskId, agentId, leaseToken, leaseGeneration, leaseExpiresAt, nowIso, attempts,
      transition.decision
    ),
    db.prepare(`
      UPDATE agent_task_effects
      SET state = 'unknown',
        error_class = COALESCE(error_class, 'expired_lease_ambiguous_dispatch'),
        updated_at = ?,
        resolved_at = ?,
        last_lease_generation = ?
      WHERE task_id = ?
        AND state = 'dispatching'
        AND ? = 'awaiting_reconciliation'
        AND EXISTS (
          SELECT 1 FROM agent_tasks
          WHERE id = ?
            AND recovery_transition_id = ?
            AND lease_generation = ?
            AND status = 'failed'
            AND recovery_state = 'awaiting_reconciliation'
            AND lease_token IS NULL
        )
    `).bind(
      nowIso, nowIso, fencedGeneration, taskId,
      transition.decision, taskId, eventId, fencedGeneration
    ),
    db.prepare(`
      INSERT INTO agent_task_recovery_audit (
        event_id, task_id, agent_id, stage, decision, reason_code, observed_at
      )
      SELECT ?, id, agent_role, 'recover', ?, ?, ?
      FROM agent_tasks
      WHERE id = ? AND agent_role = ? AND recovery_transition_id = ?
    `).bind(
      eventId, transition.decision, transition.reason, nowIso,
      taskId, agentId, eventId
    ),
    db.prepare(`
      UPDATE agent_tasks
      SET recovery_transition_id = NULL
      WHERE id = ? AND recovery_transition_id = ?
    `).bind(taskId, eventId)
  ];

  const results = await db.batch(statements);
  const changed = Number(results?.[0]?.meta?.changes ?? 0);
  const audited = Number(results?.[2]?.meta?.changes ?? 0);
  const markerCleared = Number(results?.[3]?.meta?.changes ?? 0);

  if (changed === 0) {
    return { committed: false, reason: "lease_changed_or_already_recovered", taskId };
  }
  if (changed !== 1 || audited !== 1 || markerCleared !== 1) {
    throw new Error("Atomic recovery transition receipt is inconsistent.");
  }

  return {
    committed: true,
    taskId,
    agentId,
    decision: transition.decision,
    eventId,
    leaseGeneration: fencedGeneration,
    observedAt: nowIso,
    normalizedUnknownEffectCount: Number(results?.[1]?.meta?.changes ?? 0)
  };
}
