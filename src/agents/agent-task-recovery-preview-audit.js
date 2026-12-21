import { scanDurableTaskRecoveryCandidates } from "./agent-task-recovery-candidate-scanner.js";
import { validateDurableTaskRecoveryDryRun } from "./agent-task-recovery-dry-run-validator.js";
import { buildDurableRecoveryDecisionAudit } from "./agent-task-recovery-decision-audit.js";
import { persistDurableRecoveryDecisionAudit } from "./agent-task-recovery-audit-store.js";

const DEFAULT_LIMIT = 10;
const HARD_MAX_LIMIT = 25;

/**
 * Runs an explicitly invoked, read-only recovery preview and optionally persists
 * its normalized audit. This function never calls the recovery coordinator or
 * executor and is not wired to an HTTP route, Queue, Cron, or Worker trigger.
 *
 * Audit persistence is an explicit opt-in because it writes append-only D1 rows.
 */
export async function runDurableRecoveryPreviewWithAudit({
  db,
  now = Date.now(),
  limit = DEFAULT_LIMIT,
  persistAudit = false,
  scanCandidates = scanDurableTaskRecoveryCandidates,
  validateCandidates = validateDurableTaskRecoveryDryRun,
  formatAudit = buildDurableRecoveryDecisionAudit,
  persist = persistDurableRecoveryDecisionAudit
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > HARD_MAX_LIMIT) {
    throw new Error("limit must be between 1 and 25.");
  }
  if (typeof persistAudit !== "boolean") {
    throw new Error("persistAudit must be an explicit boolean.");
  }
  if (![scanCandidates, validateCandidates, formatAudit, persist].every(fn => typeof fn === "function")) {
    throw new Error("Trusted preview and audit functions are required.");
  }

  const scan = await scanCandidates({ db, now, limit });
  if (!scan || !Array.isArray(scan.candidates) || scan.candidates.length > limit) {
    throw new Error("Recovery candidate scan returned an invalid or oversized result.");
  }

  const validation = await validateCandidates({
    db,
    candidates: scan.candidates.map(({ taskId, agentId }) => ({ taskId, agentId })),
    now,
    maxBatchSize: limit
  });
  if (!validation || validation.mode !== "dry_run" ||
      validation.databaseMutations !== false ||
      validation.coordinatorInvoked !== false ||
      validation.executorInvoked !== false ||
      validation.automaticTriggerEnabled !== false ||
      !Array.isArray(validation.results)) {
    throw new Error("Recovery dry-run validator did not satisfy the read-only contract.");
  }

  const audit = formatAudit({
    mode: "dry_run",
    observedAt: validation.observedAt,
    results: validation.results,
    maxRecords: limit
  });
  if (!audit || audit.mode !== "dry_run" ||
      audit.persistenceEnabled !== false ||
      audit.sensitivePayloadsIncluded !== false ||
      audit.recordCount !== validation.results.length) {
    throw new Error("Recovery audit formatter returned an invalid envelope.");
  }

  let persistence = { enabled: false, persisted: 0 };
  if (persistAudit) {
    const result = await persist({ db, audit });
    persistence = { enabled: true, ...result };
  }

  return {
    mode: "dry_run",
    observedAt: validation.observedAt,
    candidateCount: scan.candidates.length,
    audit,
    persistence,
    databaseMutations: persistence.enabled,
    coordinatorInvoked: false,
    executorInvoked: false,
    automaticTriggerEnabled: false
  };
}
