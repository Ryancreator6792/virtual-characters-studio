import { resolveOwnerAccessPrincipal } from "../companion/owner-access-identity.js";
import { verifyAgentTaskRecoveryEvidence } from "./agent-task-recovery-evidence-integrity.js";
import { evaluateOwnerReconciliationAuthorization } from "./owner-reconciliation-authorization-policy.js";

function positiveId(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(field + " must be a positive integer.");
  return value;
}
function requiredText(value, field, max = 128) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(field + " is invalid.");
  }
  return value.trim();
}
function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
async function digestEvidence(fingerprintInput, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") return null;
  const bytes = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(fingerprintInput));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Read-only owner reconciliation preflight.
 *
 * The owner principal is resolved only from the trusted Cloudflare Access
 * execution context. Task, effect, approval, and evidence are loaded from D1;
 * caller-supplied identity or action fingerprints are never accepted.
 *
 * A positive result is informational only. It does not consume approval,
 * acquire a reconciliation lease, resolve an effect, resume a task, enqueue
 * work, or authorize a provider call. The later atomic commit must repeat all
 * mutable predicates inside its own D1 batch.
 */
export async function inspectOwnerReconciliationPreflight({
  access, expectedEmail, db, taskId, effectId, approvalId, resolution,
  now = Date.now(), cryptoProvider = globalThis.crypto
} = {}) {
  const timestamp = normalizeNow(now);
  const id = positiveId(taskId, "taskId");
  const targetEffectId = positiveId(effectId, "effectId");
  const approvalKey = requiredText(approvalId, "approvalId");
  if (!["applied", "not_applied"].includes(resolution)) {
    throw new Error("resolution must be applied or not_applied.");
  }
  if (!db || typeof db.prepare !== "function") throw new Error("A read-only D1 database is required.");

  const identity = await resolveOwnerAccessPrincipal({ access, expectedEmail });
  if (!identity.ok) {
    return Object.freeze({ ready: false, reason: identity.reason, status: identity.status,
      mutationPerformed: false, commitAllowed: false, providerInvoked: false });
  }

  try {
    const evidence = await verifyAgentTaskRecoveryEvidence({ db, taskId: id });
    if (!evidence.verified) {
      return Object.freeze({ ready: false, reason: "evidence_invalid_manual_review_required",
        evidenceVerified: false, mutationPerformed: false, commitAllowed: false, providerInvoked: false });
    }
    const evidenceDigest = await digestEvidence(evidence.fingerprintInput, cryptoProvider);
    if (!evidenceDigest) {
      return Object.freeze({ ready: false, reason: "evidence_digest_unavailable",
        evidenceVerified: true, mutationPerformed: false, commitAllowed: false, providerInvoked: false });
    }

    const [taskRow, effectRow, approvalRow] = await Promise.all([
      db.prepare("SELECT id, status, recovery_state FROM agent_tasks WHERE id = ? LIMIT 1")
        .bind(id).first(),
      db.prepare("SELECT id, task_id, state, operation_key, request_fingerprint FROM agent_task_effects WHERE id = ? AND task_id = ? LIMIT 1")
        .bind(targetEffectId, id).first(),
      db.prepare("SELECT approval_id, owner_id, task_id, effect_id, resolution, operation_key, request_fingerprint, evidence_digest, expires_at, consumed_at, revoked_at FROM owner_reconciliation_approvals WHERE approval_id = ? LIMIT 1")
        .bind(approvalKey).first()
    ]);

    if (!taskRow || !effectRow || !approvalRow) {
      return Object.freeze({ ready: false, reason: "reconciliation_record_not_found",
        evidenceVerified: true, mutationPerformed: false, commitAllowed: false, providerInvoked: false });
    }

    const task = { id: Number(taskRow.id), status: taskRow.status, recoveryState: taskRow.recovery_state };
    const effect = { id: Number(effectRow.id), taskId: Number(effectRow.task_id), state: effectRow.state,
      operationKey: effectRow.operation_key, requestFingerprint: effectRow.request_fingerprint };
    const approval = { approvalId: approvalRow.approval_id, ownerId: approvalRow.owner_id,
      taskId: Number(approvalRow.task_id), effectId: Number(approvalRow.effect_id),
      resolution: approvalRow.resolution, operationKey: approvalRow.operation_key,
      requestFingerprint: approvalRow.request_fingerprint, evidenceDigest: approvalRow.evidence_digest,
      expiresAt: approvalRow.expires_at, consumedAt: approvalRow.consumed_at,
      revokedAt: approvalRow.revoked_at };
    const action = { taskId: id, effectId: targetEffectId, resolution,
      operationKey: effect.operationKey, requestFingerprint: effect.requestFingerprint, evidenceDigest };

    const authorization = evaluateOwnerReconciliationAuthorization({
      principal: identity.principal, task, effect, approval, action, now: timestamp
    });
    if (!authorization.authorized) {
      return Object.freeze({ ready: false, reason: authorization.reason,
        evidenceVerified: true, evidenceDigestMatched: approval.evidenceDigest === evidenceDigest,
        mutationPerformed: false, commitAllowed: false, providerInvoked: false });
    }

    return Object.freeze({
      ready: true, reason: "owner_reconciliation_preflight_passed",
      approvalId: authorization.approvalId, taskId: authorization.taskId,
      effectId: authorization.effectId, resolution: authorization.resolution,
      evidenceVerified: true, evidenceDigestMatched: true,
      observedAt: timestamp, mutationPerformed: false, commitAllowed: false,
      leaseAcquired: false, taskResumed: false, retryScheduled: false, providerInvoked: false
    });
  } catch {
    return Object.freeze({ ready: false, reason: "reconciliation_preflight_unavailable",
      mutationPerformed: false, commitAllowed: false, providerInvoked: false });
  }
}
