import { scanDurableTaskRecoveryCandidates } from "./agent-task-recovery-candidate-scanner.js";
import { validateDurableTaskRecoveryDryRun } from "./agent-task-recovery-dry-run-validator.js";
import { buildDurableRecoveryDecisionAudit } from "./agent-task-recovery-decision-audit.js";
import { persistDurableRecoveryDecisionAudit } from "./agent-task-recovery-audit-store.js";

const DEFAULT_LIMIT = 10;
const HARD_MAX_LIMIT = 25;

function validObservedAt(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return false;
  try { return new Date(value).toISOString() === value; } catch { return false; }
}
function sameIdentity(left, right) {
  return left?.taskId === right?.taskId && left?.agentId === right?.agentId;
}

/**
 * Runs an explicitly invoked, read-only recovery preview and optionally persists
 * its normalized audit. It never calls the recovery coordinator or executor and
 * is not wired to an HTTP route, Queue, Cron, or Worker trigger.
 *
 * Audit persistence is an explicit opt-in. The complete scan/validation/audit
 * identity chain is checked before any write.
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
  if (!db || typeof db.prepare !== "function") throw new Error("A valid D1 database is required.");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > HARD_MAX_LIMIT) {
    throw new Error("limit must be between 1 and 25.");
  }
  if (typeof persistAudit !== "boolean") throw new Error("persistAudit must be an explicit boolean.");
  if (![scanCandidates, validateCandidates, formatAudit, persist].every(fn => typeof fn === "function")) {
    throw new Error("Trusted preview and audit functions are required.");
  }

  const scan = await scanCandidates({ db, now, limit });
  if (!scan || !Array.isArray(scan.candidates) || scan.candidates.length > limit ||
      scan.count !== scan.candidates.length || scan.limit !== limit || !validObservedAt(scan.observedAt)) {
    throw new Error("Recovery candidate scan returned an invalid or oversized result (metadata mismatch).");
  }

  const validation = await validateCandidates({
    db,
    candidates: scan.candidates.map(({ taskId, agentId }) => ({ taskId, agentId })),
    now,
    maxBatchSize: limit
  });
  if (!validation || validation.mode !== "dry_run" ||
      validation.databaseMutations !== false || validation.coordinatorInvoked !== false ||
      validation.executorInvoked !== false || validation.automaticTriggerEnabled !== false ||
      !Array.isArray(validation.results) || validation.results.length !== scan.candidates.length ||
      validation.candidateCount !== scan.candidates.length || validation.observedAt !== scan.observedAt) {
    throw new Error("Recovery dry-run validator did not satisfy the read-only contract.");
  }
  for (let i = 0; i < scan.candidates.length; i += 1) {
    if (!sameIdentity(scan.candidates[i], validation.results[i])) {
      throw new Error("Recovery dry-run results do not match the scanned candidate identities.");
    }
  }

  const audit = formatAudit({
    mode: "dry_run",
    observedAt: validation.observedAt,
    results: validation.results,
    maxRecords: limit
  });
  if (!audit || audit.mode !== "dry_run" || audit.persistenceEnabled !== false ||
      audit.sensitivePayloadsIncluded !== false || audit.recordCount !== validation.results.length ||
      !Array.isArray(audit.records) || audit.records.length !== validation.results.length ||
      audit.observedAt !== validation.observedAt) {
    throw new Error("Recovery audit formatter returned an invalid envelope.");
  }
  for (let i = 0; i < validation.results.length; i += 1) {
    if (!sameIdentity(validation.results[i], audit.records[i]) || audit.records[i].stage !== "dry_run") {
      throw new Error("Recovery audit records do not match validated candidate identities.");
    }
  }

  let persistence = { enabled: false, persisted: 0 };
  if (persistAudit) {
    const result = await persist({ db, audit });
    if (!result || result.persisted !== audit.recordCount || !Array.isArray(result.eventIds) ||
        result.eventIds.length !== audit.recordCount ||
        result.eventIds.some(id => typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) ||
        new Set(result.eventIds).size !== result.eventIds.length) {
      throw new Error("Recovery audit persistence returned an invalid receipt.");
    }
    persistence = { enabled: true, persisted: result.persisted, eventIds: result.eventIds };
  }

  return {
    mode: "dry_run",
    observedAt: validation.observedAt,
    candidateCount: scan.candidates.length,
    audit,
    persistence,
    databaseMutations: persistence.persisted > 0,
    coordinatorInvoked: false,
    executorInvoked: false,
    automaticTriggerEnabled: false
  };
}
