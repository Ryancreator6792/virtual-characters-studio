function deny(reason) {
  return Object.freeze({ authorized: false, reason });
}

function validId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validDigest(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function validCanonicalTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

/**
 * Fail-closed policy check for a single owner reconciliation decision.
 *
 * The caller must obtain principal from resolveOwnerAccessPrincipal and load
 * task, effect, and approval from trusted server-side storage. This function
 * does not authenticate, persist, consume approvals, acquire leases, or write
 * audit records. Approval consumption must be enforced atomically by a later
 * persistence boundary before any mutation is exposed.
 */
export function evaluateOwnerReconciliationAuthorization({
  principal,
  task,
  effect,
  approval,
  action,
  now = Date.now()
} = {}) {
  if (!principal || principal.authenticated !== true ||
      principal.type !== "owner" || principal.id !== "owner") {
    return deny("verified_owner_required");
  }

  if (!task || !validId(task.id) || task.status !== "failed" ||
      task.recoveryState !== "awaiting_reconciliation") {
    return deny("task_not_reconcilable");
  }

  if (!effect || !validId(effect.id) || effect.taskId !== task.id ||
      effect.state !== "unknown" || !validText(effect.operationKey) ||
      !validDigest(effect.requestFingerprint)) {
    return deny("effect_not_reconcilable");
  }

  if (!action || action.taskId !== task.id || action.effectId !== effect.id ||
      !["applied", "not_applied"].includes(action.resolution) ||
      action.operationKey !== effect.operationKey ||
      action.requestFingerprint !== effect.requestFingerprint ||
      !validDigest(action.evidenceDigest)) {
    return deny("action_tuple_mismatch");
  }

  // Approval is a trusted server-side record, never request-body input.
  if (!approval || !validText(approval.approvalId) ||
      approval.ownerId !== "owner" || approval.taskId !== task.id ||
      approval.effectId !== effect.id || approval.resolution !== action.resolution ||
      approval.operationKey !== effect.operationKey ||
      approval.requestFingerprint !== effect.requestFingerprint ||
      approval.evidenceDigest !== action.evidenceDigest) {
    return deny("approval_tuple_mismatch");
  }

  if (approval.consumedAt !== null && approval.consumedAt !== undefined) {
    return deny("approval_already_consumed");
  }
  if (approval.revokedAt !== null && approval.revokedAt !== undefined) {
    return deny("approval_revoked");
  }

  const currentTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const expiry = new Date(approval.expiresAt).getTime();
  if (!Number.isFinite(currentTime) || !validCanonicalTimestamp(approval.expiresAt) ||
      !Number.isFinite(expiry) || expiry <= currentTime) {
    return deny("approval_expired_or_invalid");
  }

  return Object.freeze({
    authorized: true,
    reason: "authorized",
    approvalId: approval.approvalId,
    taskId: task.id,
    effectId: effect.id,
    resolution: action.resolution
  });
}
