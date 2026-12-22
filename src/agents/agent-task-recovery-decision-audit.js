const DEFAULT_MAX_RECORDS = 10;
const HARD_MAX_RECORDS = 25;

const SAFE_REASONS = new Set([
  "task_not_found",
  "task_identity_mismatch",
  "lease_not_expired",
  "expired_lease_requires_side_effect_journal_and_retry_policy",
  "due_retry_still_requires_allowlist_and_authorization_checks",
  "retry_not_due",
  "reconciliation_required",
  "task_not_recovery_eligible",
  "recovery_failed_closed",
  "executor_failed_closed",
  "task_not_found_or_agent_mismatch",
  "lease_active",
  "lease_changed_or_already_recovered"
]);

const SAFE_DECISIONS = new Set([
  "skip",
  "defer",
  "requires_recovery_classification",
  "eligible_for_executor_preflight",
  "reclaim_ready",
  "awaiting_reconciliation",
  "dead_letter"
]);

function normalizeTimestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("observedAt must be a valid timestamp.");
  return date.toISOString();
}

function normalizeIdentity(item) {
  if (!Number.isSafeInteger(item?.taskId) || item.taskId < 1) {
    throw new Error("Each audit item requires a positive taskId.");
  }
  if (typeof item.agentId !== "string" || !item.agentId.trim() || item.agentId.trim().length > 128) {
    throw new Error("Each audit item requires a valid agentId.");
  }
  return { taskId: item.taskId, agentId: item.agentId.trim() };
}

function safeReason(value) {
  return typeof value === "string" && SAFE_REASONS.has(value) ? value : "unspecified";
}

function safeDecision(value) {
  return typeof value === "string" && SAFE_DECISIONS.has(value) ? value : "unspecified";
}

/**
 * Converts dry-run or coordinator outcomes into bounded, privacy-minimized
 * decision records. This is a pure formatter: it performs no I/O and writes
 * no audit rows. Nested task, execution, provider, and journal payloads are
 * intentionally discarded.
 */
export function buildDurableRecoveryDecisionAudit({
  mode,
  observedAt,
  results,
  maxRecords = DEFAULT_MAX_RECORDS
} = {}) {
  if (!["dry_run", "preview", "recover"].includes(mode)) {
    throw new Error("mode must be dry_run, preview, or recover.");
  }
  if (!Array.isArray(results)) throw new Error("results must be an array.");
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > HARD_MAX_RECORDS) {
    throw new Error("maxRecords must be between 1 and 25.");
  }
  if (results.length > maxRecords) throw new Error("Audit batch exceeds maxRecords.");

  const timestamp = normalizeTimestamp(observedAt);
  const seen = new Set();
  const records = results.map(item => {
    const identity = normalizeIdentity(item);
    if (seen.has(identity.taskId)) throw new Error("Audit batch contains duplicate task IDs.");
    seen.add(identity.taskId);

    if (mode === "dry_run" || mode === "preview") {
      return {
        ...identity,
        stage: mode,
        decision: safeDecision(item.decision),
        reason: safeReason(item.reason)
      };
    }

    const action = item.action;
    let decision = "unspecified";
    let reason = safeReason(item.reason);
    if (action === "skipped") decision = "skip";
    else if (action === "deferred") decision = "defer";
    else if (action === "recovery_error" || action === "execution_error") decision = "error";
    else if (action === "recovery_classified") {
      decision = safeDecision(item.recovery?.decision);
      reason = safeReason(item.recovery?.reason);
    } else if (action === "execution_attempted") {
      // Attempt is not success. Keep it distinct from a completed task.
      decision = "execution_attempted";
      reason = "unspecified";
    }

    return { ...identity, stage: "recover", decision, reason };
  });

  return {
    mode,
    observedAt: timestamp,
    recordCount: records.length,
    records,
    persistenceEnabled: false,
    sensitivePayloadsIncluded: false
  };
}
