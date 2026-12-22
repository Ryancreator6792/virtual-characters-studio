function deny(reason) {
  return Object.freeze({ valid: false, reason });
}

function validTaskSnapshot(task) {
  return Boolean(task &&
    Number.isSafeInteger(task.id) && task.id > 0 &&
    typeof task.status === "string" && task.status.length > 0 &&
    typeof task.recovery_state === "string" && task.recovery_state.length > 0 &&
    Number.isSafeInteger(task.lease_generation) && task.lease_generation >= 0 &&
    typeof task.updated_at === "string" &&
    Number.isFinite(Date.parse(task.updated_at)) &&
    new Date(task.updated_at).toISOString() === task.updated_at);
}

/**
 * Validates that a read-only recovery inspection is fresh and still describes
 * the exact task snapshot loaded by the trusted caller. This is a binding
 * check only: it does not authorize resume, consume an authorization, or
 * execute a task.
 */
export function validateFreshManualResumeInspection({
  inspection,
  currentTask,
  now = Date.now(),
  maxAgeMs = 60_000
} = {}) {
  if (!inspection || !Number.isSafeInteger(inspection.taskId) || inspection.taskId < 1) {
    return deny("inspection_missing_or_invalid");
  }
  if (!validTaskSnapshot(currentTask) || currentTask.id !== inspection.taskId) {
    return deny("current_task_snapshot_invalid_or_mismatched");
  }
  if (inspection.safeToResume !== false || inspection.executionInvoked !== false) {
    return deny("inspection_contract_invalid");
  }
  if (inspection.evidence?.verified !== true) {
    return deny("recovery_evidence_not_verified");
  }
  if (!inspection.task ||
      inspection.task.status !== currentTask.status ||
      inspection.task.recoveryState !== currentTask.recovery_state ||
      inspection.task.leaseGeneration !== currentTask.lease_generation ||
      inspection.task.updatedAt !== currentTask.updated_at) {
    return deny("task_snapshot_changed_since_inspection");
  }

  const observed = Date.parse(inspection.observedAt);
  const current = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(observed) || !Number.isFinite(current) ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1 || maxAgeMs > 300_000 ||
      observed > current || current - observed > maxAgeMs) {
    return deny("inspection_stale_or_timestamp_invalid");
  }

  return Object.freeze({
    valid: true,
    reason: "fresh_inspection_matches_current_task",
    taskId: currentTask.id,
    status: currentTask.status,
    recoveryState: currentTask.recovery_state,
    leaseGeneration: currentTask.lease_generation,
    taskUpdatedAt: currentTask.updated_at,
    observedAt: new Date(observed).toISOString(),
    executionInvoked: false
  });
}
