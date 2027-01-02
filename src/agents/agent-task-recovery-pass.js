import { scanDurableTaskRecoveryCandidates } from "./agent-task-recovery-candidate-scanner.js";
import { coordinateDurableTaskRecoveryBatch } from "./agent-task-recovery-coordinator.js";

const DEFAULT_LIMIT = 10;
const HARD_MAX_LIMIT = 25;

/**
 * Runs one bounded durable-recovery pass.
 *
 * The default "preview" mode is read-only and only discovers candidates.
 * Mutating recovery/classification or allowlisted retry execution requires
 * the caller to explicitly select mode="recover" and provide trusted
 * server-side task loading and handlers. This module is not wired to any
 * automatic runtime trigger.
 */
export async function runDurableTaskRecoveryPass({
  db,
  now = Date.now(),
  limit = DEFAULT_LIMIT,
  mode = "preview",
  loadTask,
  handlers,
  env,
  clock = () => Date.now(),
  scanCandidates = scanDurableTaskRecoveryCandidates,
  coordinateBatch = coordinateDurableTaskRecoveryBatch
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > HARD_MAX_LIMIT) {
    throw new Error("limit must be between 1 and 25.");
  }
  if (!["preview", "recover"].includes(mode)) {
    throw new Error("mode must be preview or recover.");
  }
  if (typeof scanCandidates !== "function" || typeof coordinateBatch !== "function") {
    throw new Error("Trusted scanner and coordinator functions are required.");
  }
  if (mode === "recover" && (
    typeof loadTask !== "function" ||
    !handlers || typeof handlers !== "object" || Array.isArray(handlers)
  )) {
    throw new Error("Recovery mode requires trusted loadTask and handlers.");
  }

  const scan = await scanCandidates({ db, now, limit });
  if (!scan || !Array.isArray(scan.candidates)) {
    throw new Error("Recovery candidate scanner returned an invalid result.");
  }
  if (scan.candidates.length > limit) {
    throw new Error("Recovery candidate scanner exceeded the requested limit.");
  }

  if (mode === "preview") {
    return {
      mode,
      observedAt: scan.observedAt,
      candidateCount: scan.count,
      limit: scan.limit,
      candidates: scan.candidates,
      recoveryInvoked: false,
      automaticTriggerEnabled: false
    };
  }

  const coordination = await coordinateBatch({
    db,
    candidates: scan.candidates.map(candidate => ({
      taskId: candidate.taskId,
      agentId: candidate.agentId,
      leaseGeneration: candidate.leaseGeneration
    })),
    loadTask,
    handlers,
    env,
    now,
    clock,
    maxBatchSize: limit
  });

  return {
    mode,
    observedAt: scan.observedAt,
    candidateCount: scan.count,
    limit: scan.limit,
    recoveryInvoked: true,
    automaticTriggerEnabled: false,
    coordination
  };
}
