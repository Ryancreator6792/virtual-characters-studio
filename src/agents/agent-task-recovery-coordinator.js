import { recoverExpiredAgentTaskLeaseWithAtomicAudit } from "./agent-task-recovery-atomic-integration.js";
import { runAllowlistedDurableAgentTask } from "./agent-task-durable-executor.js";
import { verifyAgentTaskRecoveryEvidence } from "./agent-task-recovery-evidence-integrity.js";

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


async function inspectRecoveryEvidence({ verifyEvidence, db, taskId }) {
  try {
    const evidence = await verifyEvidence({ db, taskId });
    return evidence?.verified === true
      ? { verified: true }
      : { verified: false, reason: "recovery_evidence_invalid" };
  } catch {
    return { verified: false, reason: "recovery_evidence_unavailable" };
  }
}

function dueAtOrBefore(value, nowIso) {
  if (typeof value !== "string" || !value.trim()) return false;
  const due = Date.parse(value);
  return Number.isFinite(due) && due <= Date.parse(nowIso);
}

/**
 * Runs one explicit, bounded recovery pass over caller-selected task identities.
 *
 * This coordinator is intentionally not wired to a Queue, HTTP route, cron,
 * or Worker entrypoint. It never scans the database and never schedules itself.
 * Before classification or retry execution, durable task/effect/audit evidence
 * is verified read-only. Invalid or unavailable evidence fails closed. Expired
 * processing leases are then classified and atomically fenced with a
 * privacy-minimized recovery audit record. A retry_wait task is passed to the
 * existing allowlisted executor only after next_attempt_at is due; the executor
 * performs the atomic claim itself.
 */
export async function coordinateDurableTaskRecoveryBatch({
  db,
  candidates,
  loadTask,
  handlers,
  env,
  now = Date.now(),
  clock = () => Date.now(),
  maxBatchSize = DEFAULT_MAX_BATCH_SIZE,
  recoverExpired = recoverExpiredAgentTaskLeaseWithAtomicAudit,
  executeTask = runAllowlistedDurableAgentTask,
  verifyEvidence = verifyAgentTaskRecoveryEvidence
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
    throw new Error("Recovery batch exceeds maxBatchSize.");
  }
  if (typeof loadTask !== "function" || typeof recoverExpired !== "function" ||
      typeof executeTask !== "function" || typeof verifyEvidence !== "function") {
    throw new Error("Trusted loadTask, recovery, execution, and evidence verification functions are required.");
  }

  const nowIso = normalizeNow(now);
  const normalized = candidates.map(candidate => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new Error("Each recovery candidate must be an object.");
    }
    const normalizedCandidate = {
      taskId: positiveTaskId(candidate.taskId),
      agentId: requiredAgentId(candidate.agentId)
    };
    if (candidate.leaseGeneration !== undefined) {
      if (!Number.isSafeInteger(candidate.leaseGeneration) || candidate.leaseGeneration < 0) {
        throw new Error("candidate leaseGeneration must be a non-negative integer.");
      }
      normalizedCandidate.leaseGeneration = candidate.leaseGeneration;
    }
    return normalizedCandidate;
  });
  const seen = new Set();
  for (const candidate of normalized) {
    if (seen.has(candidate.taskId)) {
      throw new Error("Recovery batch contains duplicate task IDs.");
    }
    seen.add(candidate.taskId);
  }

  // Preflight every candidate before any recovery or execution mutation.
  const snapshots = [];
  for (const candidate of normalized) {
    const task = await loadTask({ db, taskId: candidate.taskId });
    if (!task) {
      snapshots.push({ ...candidate, task: null, preflightReason: "task_not_found" });
      continue;
    }
    if (task.id !== candidate.taskId || task.agentId !== candidate.agentId) {
      snapshots.push({ ...candidate, task, preflightReason: "task_identity_mismatch" });
      continue;
    }
    if (candidate.leaseGeneration !== undefined &&
        task.leaseGeneration !== candidate.leaseGeneration) {
      snapshots.push({ ...candidate, task, preflightReason: "lease_generation_changed" });
      continue;
    }
    snapshots.push({ ...candidate, task, preflightReason: null });
  }

  const results = [];
  for (const snapshot of snapshots) {
    if (snapshot.preflightReason) {
      results.push({
        taskId: snapshot.taskId,
        agentId: snapshot.agentId,
        action: "skipped",
        reason: snapshot.preflightReason
      });
      continue;
    }

    const task = snapshot.task;
    if (task.status === "processing" && task.recoveryState !== "ready") {
      results.push({
        taskId: snapshot.taskId,
        agentId: snapshot.agentId,
        action: "skipped",
        reason: "task_not_recovery_eligible"
      });
      continue;
    }

    if (task.status === "processing") {
      const evidence = await inspectRecoveryEvidence({ verifyEvidence, db, taskId: snapshot.taskId });
      if (!evidence.verified) {
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "skipped",
          reason: evidence.reason
        });
        continue;
      }
      try {
        const recovery = await recoverExpired({
          db,
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          now: nowIso
        });
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "recovery_classified",
          recovery
        });
      } catch {
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "recovery_error",
          reason: "recovery_failed_closed"
        });
      }
      continue;
    }

    if (task.status === "queued" && task.recoveryState === "retry_wait") {
      if (!dueAtOrBefore(task.nextAttemptAt, nowIso)) {
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "deferred",
          reason: "retry_not_due"
        });
        continue;
      }

      const evidence = await inspectRecoveryEvidence({ verifyEvidence, db, taskId: snapshot.taskId });
      if (!evidence.verified) {
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "skipped",
          reason: evidence.reason
        });
        continue;
      }

      try {
        const execution = await executeTask({
          db,
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          loadTask,
          handlers,
          env,
          now: nowIso,
          clock
        });
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "execution_attempted",
          execution
        });
      } catch {
        results.push({
          taskId: snapshot.taskId,
          agentId: snapshot.agentId,
          action: "execution_error",
          reason: "executor_failed_closed"
        });
      }
      continue;
    }

    results.push({
      taskId: snapshot.taskId,
      agentId: snapshot.agentId,
      action: "skipped",
      reason: task.status === "failed" && task.recoveryState === "awaiting_reconciliation"
        ? "reconciliation_required"
        : "task_not_recovery_eligible"
    });
  }

  return {
    processed: results.length,
    batchSize: normalized.length,
    automaticTriggerEnabled: false,
    results
  };
}
