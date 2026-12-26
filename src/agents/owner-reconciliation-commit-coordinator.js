import { resolveOwnerAccessPrincipal } from "../companion/owner-access-identity.js";
import { verifyAgentTaskRecoveryEvidence } from "./agent-task-recovery-evidence-integrity.js";
import { evaluateOwnerReconciliationAuthorization } from "./owner-reconciliation-authorization-policy.js";
import { claimAgentTaskReconciliationLease, releaseAgentTaskReconciliationLease } from "./agent-task-reconciliation-lease-store.js";
import {
  commitOwnerReconciliationResolution,
  findOwnerReconciliationCommitReceipt
} from "./owner-reconciliation-atomic-commit.js";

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
function randomHex(bytesLength, cryptoProvider) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required.");
  }
  const bytes = new Uint8Array(bytesLength);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function sha256Hex(value, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A cryptographic digest provider is required.");
  }
  const digest = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function reconstructPreCommitEvidenceFingerprint(evidence, effectId, resolution, receipt) {
  let snapshot;
  try {
    snapshot = JSON.parse(evidence.fingerprintInput);
  } catch {
    return null;
  }
  if (!snapshot || !Array.isArray(snapshot.effects)) return null;
  const effect = snapshot.effects.find(item => item.id === effectId);
  const targetState = resolution === "applied" ? "reconciled_applied" : "reconciled_not_applied";
  if (!effect || effect.state !== targetState || !Array.isArray(effect.events) || effect.events.length < 2) return null;

  const commitEvent = effect.events[effect.events.length - 1];
  if (commitEvent.eventType !== "effect." + targetState ||
      commitEvent.fromState !== "unknown" || commitEvent.toState !== targetState ||
      commitEvent.createdAt !== receipt.committed_at ||
      effect.updatedAt !== receipt.committed_at ||
      effect.lastLeaseGeneration !== receipt.lease_generation) return null;

  effect.events.pop();
  const previousEvent = effect.events[effect.events.length - 1];
  if (!previousEvent || previousEvent.toState !== "unknown") return null;
  effect.state = "unknown";
  effect.updatedAt = previousEvent.createdAt;
  effect.resolvedAt = previousEvent.createdAt;
  return JSON.stringify(snapshot);
}

function replayResult(receipt) {
  return Object.freeze({
    committed: true,
    replayed: true,
    approvalId: receipt.approval_id,
    taskId: receipt.task_id,
    effectId: receipt.effect_id,
    resolution: receipt.resolution,
    state: receipt.resolution === "applied" ? "reconciled_applied" : "reconciled_not_applied",
    reconciliationEventId: receipt.reconciliation_event_id,
    leaseGeneration: receipt.lease_generation,
    committedAt: receipt.committed_at,
    taskResumed: false,
    retryScheduled: false,
    providerInvoked: false
  });
}
async function releaseClaim(db, taskId, lease, now, cryptoProvider) {
  try {
    await releaseAgentTaskReconciliationLease({
      db,
      taskId,
      actorId: "owner",
      token: lease.token,
      generation: lease.generation,
      now,
      eventIdFactory: () => randomHex(16, cryptoProvider)
    });
  } catch {
    // A failed cleanup never weakens the lease fence; the lease expires naturally.
  }
}

/**
 * Owner-authenticated, manual-only reconciliation coordinator.
 *
 * Identity is resolved exclusively from the trusted Cloudflare Access context.
 * Evidence, task, effect, and approval are loaded server-side. The coordinator
 * claims a short-lived owner reconciliation lease and delegates all writes to
 * the existing atomic commit primitive. It does not expose a route, resume a
 * task, schedule retries, publish Queue work, or invoke a provider.
 */
export async function commitOwnerReconciliationForOwner({
  access,
  expectedEmail,
  db,
  taskId,
  effectId,
  approvalId,
  resolution,
  now,
  clock = () => Date.now(),
  leaseDurationMs = 60000,
  cryptoProvider = globalThis.crypto
} = {}) {
  const identity = await resolveOwnerAccessPrincipal({ access, expectedEmail });
  if (!identity.ok) {
    return Object.freeze({
      committed: false,
      replayed: false,
      reason: identity.reason,
      status: identity.status,
      taskResumed: false,
      retryScheduled: false,
      providerInvoked: false
    });
  }
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    return Object.freeze({ committed: false, replayed: false, reason: "reconciliation_storage_unavailable" });
  }

  const id = positiveId(taskId, "taskId");
  const targetEffectId = positiveId(effectId, "effectId");
  const approvalKey = requiredText(approvalId, "approvalId");
  if (!["applied", "not_applied"].includes(resolution)) {
    throw new Error("resolution must be applied or not_applied.");
  }
  if (typeof clock !== "function") throw new Error("clock must be a function.");
  const observedAt = normalizeNow(now === undefined ? clock() : now);
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1000 || leaseDurationMs > 900000) {
    throw new Error("leaseDurationMs must be between 1000 and 900000.");
  }

  let evidence;
  let evidenceDigest;
  let taskRow;
  let effectRow;
  let approvalRow;
  try {
    evidence = await verifyAgentTaskRecoveryEvidence({ db, taskId: id });
    if (!evidence.verified || typeof evidence.fingerprintInput !== "string") {
      return Object.freeze({ committed: false, replayed: false, reason: "evidence_invalid_manual_review_required" });
    }
    evidenceDigest = await sha256Hex(evidence.fingerprintInput, cryptoProvider);
    [taskRow, effectRow, approvalRow] = await Promise.all([
      db.prepare("SELECT id, status, recovery_state FROM agent_tasks WHERE id = ? LIMIT 1").bind(id).first(),
      db.prepare("SELECT id, task_id, state, operation_key, request_fingerprint FROM agent_task_effects WHERE id = ? AND task_id = ? LIMIT 1")
        .bind(targetEffectId, id).first(),
      db.prepare("SELECT approval_id, owner_id, task_id, effect_id, resolution, operation_key, request_fingerprint, evidence_digest, expires_at, consumed_at, revoked_at FROM owner_reconciliation_approvals WHERE approval_id = ? LIMIT 1")
        .bind(approvalKey).first()
    ]);
  } catch {
    return Object.freeze({ committed: false, replayed: false, reason: "reconciliation_preflight_unavailable" });
  }

  if (!taskRow || !effectRow || !approvalRow) {
    return Object.freeze({ committed: false, replayed: false, reason: "reconciliation_record_not_found" });
  }
  const task = {
    id: Number(taskRow.id),
    status: taskRow.status,
    recoveryState: taskRow.recovery_state
  };
  const effect = {
    id: Number(effectRow.id),
    taskId: Number(effectRow.task_id),
    state: effectRow.state,
    operationKey: effectRow.operation_key,
    requestFingerprint: effectRow.request_fingerprint
  };
  const approval = {
    approvalId: approvalRow.approval_id,
    ownerId: approvalRow.owner_id,
    taskId: Number(approvalRow.task_id),
    effectId: Number(approvalRow.effect_id),
    resolution: approvalRow.resolution,
    operationKey: approvalRow.operation_key,
    requestFingerprint: approvalRow.request_fingerprint,
    evidenceDigest: approvalRow.evidence_digest,
    expiresAt: approvalRow.expires_at,
    consumedAt: approvalRow.consumed_at,
    revokedAt: approvalRow.revoked_at
  };
  const action = {
    taskId: id,
    effectId: targetEffectId,
    resolution,
    operationKey: effect.operationKey,
    requestFingerprint: effect.requestFingerprint,
    evidenceDigest
  };

  // A successful commit appends one reconciliation event to the evidence
  // chain. On replay, look up the immutable receipt using the approval's
  // original evidence digest, then reconstruct and verify the exact pre-commit
  // evidence snapshot before returning the prior result.
  try {
    const receiptAction = { ...action, evidenceDigest: approval.evidenceDigest };
    const prior = await findOwnerReconciliationCommitReceipt({
      db, principal: identity.principal, task, effect, approval, action: receiptAction
    });
    if (prior) {
      const originalFingerprint = reconstructPreCommitEvidenceFingerprint(
        evidence, targetEffectId, resolution, prior
      );
      if (!originalFingerprint ||
          await sha256Hex(originalFingerprint, cryptoProvider) !== prior.evidence_digest ||
          prior.evidence_digest !== approval.evidenceDigest) {
        return Object.freeze({
          committed: false,
          replayed: false,
          reason: "commit_replay_evidence_mismatch_manual_review_required"
        });
      }
      return replayResult(prior);
    }
  } catch {
    return Object.freeze({ committed: false, replayed: false, reason: "commit_receipt_lookup_unavailable" });
  }

  const authorization = evaluateOwnerReconciliationAuthorization({
    principal: identity.principal,
    task,
    effect,
    approval,
    action,
    now: observedAt
  });
  if (!authorization.authorized) {
    return Object.freeze({ committed: false, replayed: false, reason: authorization.reason });
  }

  let claim;
  try {
    claim = await claimAgentTaskReconciliationLease({
      db,
      taskId: id,
      actorId: identity.principal.id,
      now: observedAt,
      leaseDurationMs,
      tokenFactory: () => randomHex(32, cryptoProvider),
      eventIdFactory: () => randomHex(16, cryptoProvider)
    });
  } catch {
    return Object.freeze({ committed: false, replayed: false, reason: "reconciliation_lease_unavailable" });
  }
  if (!claim.claimed) {
    return Object.freeze({ committed: false, replayed: false, reason: claim.reason });
  }

  try {
    const commitAt = normalizeNow(clock());
    const commitArgs = {
      db,
      principal: identity.principal,
      task,
      effect,
      approval,
      action,
      leaseToken: claim.lease.token,
      leaseGeneration: claim.lease.generation,
      now: commitAt,
      eventIdFactory: () => randomHex(16, cryptoProvider)
    };
    const result = await commitOwnerReconciliationResolution(commitArgs);
    if (result.committed) return result;
    await releaseClaim(db, id, claim.lease, normalizeNow(clock()), cryptoProvider);
    return Object.freeze({ ...result, taskResumed: false, retryScheduled: false, providerInvoked: false });
  } catch {
    // The first response may have been lost after D1 committed. Resolve that
    // ambiguity from the immutable receipt before releasing the exact lease.
    try {
      const prior = await findOwnerReconciliationCommitReceipt({
        db, principal: identity.principal, task, effect, approval, action
      });
      if (prior) return replayResult(prior);
    } catch {
      return Object.freeze({ committed: false, replayed: false, reason: "commit_outcome_unknown_manual_review_required" });
    }
    await releaseClaim(db, id, claim.lease, normalizeNow(clock()), cryptoProvider);
    return Object.freeze({ committed: false, replayed: false, reason: "atomic_commit_failed" });
  }
}
