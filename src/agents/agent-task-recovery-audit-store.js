const MAX_RECORDS = 25;
const MODES = new Set(["dry_run", "preview", "recover"]);
const DECISIONS = new Set([
  "skip", "defer", "requires_recovery_classification",
  "eligible_for_executor_preflight", "reclaim_ready",
  "awaiting_reconciliation", "dead_letter", "error",
  "execution_attempted", "unspecified"
]);
const REASONS = new Set([
  "task_not_found", "task_identity_mismatch", "lease_not_expired",
  "expired_lease_requires_side_effect_journal_and_retry_policy",
  "due_retry_still_requires_allowlist_and_authorization_checks",
  "retry_not_due", "reconciliation_required", "task_not_recovery_eligible",
  "recovery_failed_closed", "executor_failed_closed",
  "task_not_found_or_agent_mismatch", "lease_active",
  "lease_changed_or_already_recovered", "unspecified"
]);

function validTimestamp(value) {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

function validEventId(value) {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

/**
 * Explicit D1 persistence adapter for already-normalized recovery audit data.
 * It is deliberately not called by the recovery pass or Worker entrypoint.
 * D1 batch provides all-or-nothing insertion for the bounded record set.
 */
export async function persistDurableRecoveryDecisionAudit({
  db,
  audit,
  eventIdFactory = () => globalThis.crypto.randomUUID().replaceAll("-", "")
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }
  if (!audit || typeof audit !== "object" || Array.isArray(audit) ||
      !MODES.has(audit.mode) || !validTimestamp(audit.observedAt) ||
      !Array.isArray(audit.records) || audit.records.length > MAX_RECORDS ||
      audit.recordCount !== audit.records.length) {
    throw new Error("A valid bounded recovery audit envelope is required.");
  }
  if (typeof eventIdFactory !== "function") {
    throw new Error("A trusted event ID factory is required.");
  }

  const seenTasks = new Set();
  const seenEvents = new Set();
  const rows = audit.records.map(record => {
    if (!record || !Number.isSafeInteger(record.taskId) || record.taskId < 1 ||
        typeof record.agentId !== "string" || !record.agentId.trim() ||
        record.agentId.trim().length > 128 ||
        record.stage !== audit.mode ||
        !DECISIONS.has(record.decision) || !REASONS.has(record.reason)) {
      throw new Error("Recovery audit record failed validation.");
    }
    if (seenTasks.has(record.taskId)) {
      throw new Error("Recovery audit batch contains duplicate task IDs.");
    }
    seenTasks.add(record.taskId);

    const eventId = eventIdFactory();
    if (!validEventId(eventId) || seenEvents.has(eventId)) {
      throw new Error("Event ID factory returned an invalid or duplicate ID.");
    }
    seenEvents.add(eventId);
    return {
      eventId,
      taskId: record.taskId,
      agentId: record.agentId.trim(),
      stage: record.stage,
      decision: record.decision,
      reason: record.reason,
      observedAt: audit.observedAt
    };
  });

  if (rows.length === 0) return { persisted: 0, eventIds: [] };

  const statements = rows.map(row => db.prepare(`
    INSERT INTO agent_task_recovery_audit (
      event_id, task_id, agent_id, stage, decision, reason_code, observed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    row.eventId, row.taskId, row.agentId, row.stage,
    row.decision, row.reason, row.observedAt
  ));

  await db.batch(statements);
  return { persisted: rows.length, eventIds: rows.map(row => row.eventId) };
}
