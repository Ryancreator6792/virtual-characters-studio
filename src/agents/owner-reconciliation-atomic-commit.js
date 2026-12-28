import { evaluateOwnerReconciliationAuthorization } from "./owner-reconciliation-authorization-policy.js";

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }
}
function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(field + " must be a positive integer.");
  return value;
}
function requiredText(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new Error(field + " is invalid.");
  return value.trim();
}
function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function leaseCredentials(token, generation) {
  const value = requiredText(token, "leaseToken", 64);
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error("leaseToken must be 32 bytes of lowercase hexadecimal.");
  return { token: value, generation: positiveInteger(generation, "leaseGeneration") };
}
function createEventId(cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") throw new Error("A cryptographically secure random source is required.");
  const bytes = new Uint8Array(16);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function eventId(factory) {
  if (typeof factory !== "function") throw new Error("A trusted event ID factory is required.");
  const value = requiredText(factory(), "eventId", 32);
  if (!/^[0-9a-f]{32}$/.test(value)) throw new Error("eventId must be 16 bytes of lowercase hexadecimal.");
  return value;
}
function verifiedOwner(principal) {
  return principal?.authenticated === true && principal?.type === "owner" && principal?.id === "owner";
}

function replayResult(prior, resolution) {
  return {
    committed: true, replayed: true, approvalId: prior.approval_id,
    taskId: prior.task_id, effectId: prior.effect_id, resolution: prior.resolution,
    state: resolution === "applied" ? "reconciled_applied" : "reconciled_not_applied",
    reconciliationEventId: prior.reconciliation_event_id,
    leaseGeneration: prior.lease_generation, committedAt: prior.committed_at,
    taskResumed: false, retryScheduled: false, providerInvoked: false
  };
}

export async function findOwnerReconciliationCommitReceipt({ db, principal, task, effect, approval, action }) {
  if (!verifiedOwner(principal) || !task || !effect || !approval || !action ||
      !Number.isSafeInteger(task.id) || !Number.isSafeInteger(effect.id) ||
      typeof approval.approvalId !== "string" ||
      effect.taskId !== task.id ||
      action.taskId !== task.id || action.effectId !== effect.id ||
      action.operationKey !== effect.operationKey ||
      action.requestFingerprint !== effect.requestFingerprint ||
      !["applied", "not_applied"].includes(action.resolution) ||
      typeof action.evidenceDigest !== "string" ||
      !/^[0-9a-f]{64}$/.test(action.evidenceDigest)) return null;
  const target = action.resolution === "applied" ? "reconciled_applied" : "reconciled_not_applied";
  return db.prepare(`
    SELECT resolution_commit.approval_id, resolution_commit.task_id, resolution_commit.effect_id, resolution_commit.resolution,
           resolution_commit.operation_key, resolution_commit.request_fingerprint, resolution_commit.evidence_digest,
           resolution_commit.reconciliation_event_id, resolution_commit.lease_generation, resolution_commit.committed_at
    FROM owner_reconciliation_resolution_commits resolution_commit
    JOIN owner_reconciliation_approvals approval
      ON approval.approval_id = resolution_commit.approval_id
    JOIN owner_reconciliation_approval_audit approval_audit
      ON approval_audit.approval_id = approval.approval_id
    JOIN agent_task_reconciliation_audit reconciliation_audit
      ON reconciliation_audit.event_id = resolution_commit.reconciliation_event_id
     AND reconciliation_audit.event_type = 'effect_resolved'
    JOIN agent_task_effects effect_row
      ON effect_row.id = resolution_commit.effect_id AND effect_row.task_id = resolution_commit.task_id
    WHERE resolution_commit.approval_id = ?
      AND approval.task_id = resolution_commit.task_id
      AND approval.effect_id = resolution_commit.effect_id
      AND approval.resolution = resolution_commit.resolution
      AND approval.operation_key = resolution_commit.operation_key
      AND approval.request_fingerprint = resolution_commit.request_fingerprint
      AND approval.evidence_digest = resolution_commit.evidence_digest
      AND resolution_commit.task_id = ? AND resolution_commit.effect_id = ?
      AND resolution_commit.resolution = ?
      AND resolution_commit.operation_key = ?
      AND resolution_commit.request_fingerprint = ?
      AND resolution_commit.evidence_digest = ?
      AND approval.owner_id = 'owner'
      AND approval.consumed_at = resolution_commit.committed_at
      AND approval.consumption_event_id = resolution_commit.reconciliation_event_id
      AND approval_audit.consumed_at = resolution_commit.committed_at
      AND approval_audit.consumption_event_id = resolution_commit.reconciliation_event_id
      AND approval_audit.task_id = resolution_commit.task_id
      AND approval_audit.effect_id = resolution_commit.effect_id
      AND approval_audit.resolution = resolution_commit.resolution
      AND approval_audit.operation_key = resolution_commit.operation_key
      AND approval_audit.request_fingerprint = resolution_commit.request_fingerprint
      AND approval_audit.evidence_digest = resolution_commit.evidence_digest
      AND reconciliation_audit.task_id = resolution_commit.task_id
      AND reconciliation_audit.actor_id = 'owner'
      AND reconciliation_audit.generation = resolution_commit.lease_generation
      AND effect_row.state = ?
      AND effect_row.operation_key = resolution_commit.operation_key
      AND effect_row.request_fingerprint = resolution_commit.request_fingerprint
  `).bind(approval.approvalId, task.id, effect.id, action.resolution,
    effect.operationKey, effect.requestFingerprint, action.evidenceDigest, target).first();
}

/**
 * One D1 batch commits approval consumption, both immutable audit receipts,
 * effect transition, cross-record commit receipt, and lease release.
 *
 * principal must come from resolveOwnerAccessPrincipal. task/effect/approval
 * must be loaded by trusted server-side code. The lease token is server-side
 * only and is never returned. This module is not a route or executor.
 */
export async function commitOwnerReconciliationResolution({
  db, principal, task, effect, approval, action,
  leaseToken, leaseGeneration, now = Date.now(), eventIdFactory = createEventId
} = {}) {
  validateDatabase(db);
  const nowIso = normalizeNow(now);

  // A retry after a committed batch (for example, response lost on process
  // shutdown) returns the durable receipt, but only to the verified owner.
  const prior = await findOwnerReconciliationCommitReceipt({ db, principal, task, effect, approval, action });
  if (prior) return replayResult(prior, action.resolution);

  const lease = leaseCredentials(leaseToken, leaseGeneration);
  const authorization = evaluateOwnerReconciliationAuthorization({
    principal, task, effect, approval, action, now: nowIso
  });
  if (!authorization.authorized) {
    return { committed: false, replayed: false, reason: authorization.reason };
  }

  const taskId = positiveInteger(authorization.taskId, "taskId");
  const effectId = positiveInteger(authorization.effectId, "effectId");
  const operationKey = requiredText(effect.operationKey, "operationKey");
  const fingerprint = requiredText(effect.requestFingerprint, "requestFingerprint", 64);
  const evidenceDigest = requiredText(action.evidenceDigest, "evidenceDigest", 64);
  if (!/^[0-9a-f]{64}$/.test(fingerprint) || !/^[0-9a-f]{64}$/.test(evidenceDigest)) {
    throw new Error("Fingerprint and evidence digest must be lowercase SHA-256 values.");
  }
  const target = authorization.resolution === "applied" ? "reconciled_applied" : "reconciled_not_applied";
  const receiptEventId = eventId(eventIdFactory);
  const actor = "owner";

  // Step 1: consume only if the complete approval tuple, current task/effect,
  // and exact active lease all still match at transaction time.
  const consume = db.prepare(`
    UPDATE owner_reconciliation_approvals SET consumed_at = ?, consumption_event_id = ?
    WHERE approval_id = ? AND owner_id = 'owner'
      AND task_id = ? AND effect_id = ? AND resolution = ?
      AND operation_key = ? AND request_fingerprint = ? AND evidence_digest = ?
      AND consumed_at IS NULL AND revoked_at IS NULL
      AND expires_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
      AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) = expires_at
      AND expires_at > ?
      AND EXISTS (
        SELECT 1 FROM agent_tasks task
        JOIN agent_task_effects effect_row ON effect_row.task_id = task.id
        JOIN agent_task_reconciliation_leases lease ON lease.task_id = task.id
        WHERE task.id = ? AND effect_row.id = ? AND effect_row.state = 'unknown'
          AND effect_row.operation_key = ? AND effect_row.request_fingerprint = ?
          AND task.status = 'failed' AND task.recovery_state = 'awaiting_reconciliation'
          AND lease.actor_id = 'owner' AND lease.lease_token = ?
          AND lease.generation = ? AND lease.expires_at > ?
      )
  `).bind(nowIso, receiptEventId, authorization.approvalId, taskId, effectId, authorization.resolution,
    operationKey, fingerprint, evidenceDigest, nowIso, taskId, effectId,
    operationKey, fingerprint, lease.token, lease.generation, nowIso);

  const approvalAudit = db.prepare(`
    INSERT INTO owner_reconciliation_approval_audit
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, consumed_at, consumption_event_id)
    SELECT approval_id, owner_id, task_id, effect_id, resolution, operation_key,
           request_fingerprint, evidence_digest, consumed_at, consumption_event_id
    FROM owner_reconciliation_approvals
    WHERE approval_id = ? AND consumed_at = ? AND consumption_event_id = ?
      AND EXISTS (SELECT 1 FROM agent_task_effects
        WHERE id = ? AND task_id = ? AND state = 'unknown')
  `).bind(authorization.approvalId, nowIso, receiptEventId, effectId, taskId);

  const transition = db.prepare(`
    UPDATE agent_task_effects SET state = ?, updated_at = ?, resolved_at = ?
    WHERE id = ? AND task_id = ? AND state = 'unknown'
      AND operation_key = ? AND request_fingerprint = ?
      AND EXISTS (SELECT 1 FROM agent_tasks task
        JOIN agent_task_reconciliation_leases lease ON lease.task_id = task.id
        JOIN owner_reconciliation_approval_audit approval_audit
          ON approval_audit.task_id = task.id
        WHERE task.id = agent_task_effects.task_id
          AND task.status = 'failed' AND task.recovery_state = 'awaiting_reconciliation'
          AND approval_audit.approval_id = ? AND approval_audit.consumed_at = ?
          AND approval_audit.consumption_event_id = ?
          AND lease.actor_id = 'owner' AND lease.lease_token = ?
          AND lease.generation = ? AND lease.expires_at > ?)
  `).bind(target, nowIso, nowIso, effectId, taskId, operationKey, fingerprint,
    authorization.approvalId, nowIso, receiptEventId, lease.token, lease.generation, nowIso);

  const reconciliationAudit = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT ?, lease.task_id, 'owner', 'effect_resolved', lease.generation, lease.expires_at, ?
    FROM agent_task_reconciliation_leases lease
    JOIN agent_task_effects effect_row ON effect_row.task_id = lease.task_id
    JOIN owner_reconciliation_approval_audit approval_audit
      ON approval_audit.task_id = lease.task_id
    WHERE lease.task_id = ? AND lease.actor_id = 'owner'
      AND lease.lease_token = ? AND lease.generation = ? AND lease.expires_at > ?
      AND effect_row.id = ? AND effect_row.state = ?
      AND effect_row.operation_key = ? AND effect_row.request_fingerprint = ?
      AND approval_audit.approval_id = ? AND approval_audit.consumed_at = ?
      AND approval_audit.consumption_event_id = ?
  `).bind(receiptEventId, nowIso, taskId, lease.token, lease.generation, nowIso,
    effectId, target, operationKey, fingerprint, authorization.approvalId, nowIso, receiptEventId);

  const commitReceipt = db.prepare(`
    INSERT INTO owner_reconciliation_resolution_commits
      (approval_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, reconciliation_event_id,
       lease_generation, committed_at)
    SELECT approval.approval_id, approval.task_id, approval.effect_id,
      approval.resolution, approval.operation_key, approval.request_fingerprint,
      approval.evidence_digest, ?, ?, ?
    FROM owner_reconciliation_approvals approval
    JOIN owner_reconciliation_approval_audit approval_audit
      ON approval_audit.approval_id = approval.approval_id
    JOIN agent_task_effects effect_row
      ON effect_row.id = approval.effect_id AND effect_row.task_id = approval.task_id
    JOIN agent_task_reconciliation_audit reconciliation_audit
      ON reconciliation_audit.event_id = ?
     AND reconciliation_audit.task_id = approval.task_id
     AND reconciliation_audit.event_type = 'effect_resolved'
    WHERE approval.approval_id = ? AND approval.consumed_at = ?
      AND approval.consumption_event_id = ?
      AND approval_audit.consumed_at = ?
      AND approval_audit.consumption_event_id = ?
      AND effect_row.state = ?
      AND NOT EXISTS (SELECT 1 FROM owner_reconciliation_resolution_commits
        WHERE task_id = approval.task_id OR approval_id = approval.approval_id)
  `).bind(receiptEventId, lease.generation, nowIso, receiptEventId,
    authorization.approvalId, nowIso, receiptEventId, nowIso, receiptEventId, target);

  const release = db.prepare(`
    UPDATE agent_task_reconciliation_leases
    SET actor_id = NULL, lease_token = NULL, expires_at = NULL, updated_at = ?
    WHERE task_id = ? AND actor_id = 'owner' AND lease_token = ?
      AND generation = ? AND expires_at > ?
      AND EXISTS (SELECT 1 FROM owner_reconciliation_resolution_commits resolution_commit
        WHERE resolution_commit.approval_id = ? AND resolution_commit.task_id = ?
          AND resolution_commit.effect_id = ? AND resolution_commit.reconciliation_event_id = ?)
  `).bind(nowIso, taskId, lease.token, lease.generation, nowIso,
    authorization.approvalId, taskId, effectId, receiptEventId);

  // If approval consumption happened but the full commit receipt did not,
  // abort the entire batch. NULL violates the immutable audit table's key.
  const commitGuard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT NULL, ?, 'owner', 'effect_resolved', ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM owner_reconciliation_approvals
      WHERE approval_id = ? AND consumed_at = ? AND consumption_event_id = ?)
      AND NOT EXISTS (SELECT 1 FROM owner_reconciliation_resolution_commits
        WHERE approval_id = ?)
  `).bind(taskId, lease.generation, nowIso, nowIso,
    authorization.approvalId, nowIso, receiptEventId, authorization.approvalId);

  // If the commit receipt exists but the exact lease remains held, abort too.
  const releaseGuard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT NULL, ?, 'owner', 'effect_resolved', ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM owner_reconciliation_resolution_commits
      WHERE approval_id = ? AND reconciliation_event_id = ?)
      AND EXISTS (SELECT 1 FROM agent_task_reconciliation_leases
        WHERE task_id = ? AND actor_id = 'owner' AND lease_token = ?
          AND generation = ? AND expires_at > ?)
  `).bind(taskId, lease.generation, nowIso, nowIso, authorization.approvalId,
    receiptEventId, taskId, lease.token, lease.generation, nowIso);

  const results = await db.batch([
    consume, approvalAudit, transition, reconciliationAudit,
    commitReceipt, release, commitGuard, releaseGuard
  ]);
  const consumed = Number(results?.[0]?.meta?.changes ?? 0) === 1;
  if (!consumed) {
    // Another concurrent invocation may have committed after the initial
    // read. Re-read the durable receipt so a lost response is distinguishable
    // from a stale lease or approval denial.
    const completed = await findOwnerReconciliationCommitReceipt({ db, principal, task, effect, approval, action });
    if (completed) return replayResult(completed, action.resolution);
    return { committed: false, replayed: false, reason: "approval_or_lease_not_current" };
  }
  if (Number(results?.[1]?.meta?.changes ?? 0) !== 1 ||
      Number(results?.[2]?.meta?.changes ?? 0) !== 1 ||
      Number(results?.[3]?.meta?.changes ?? 0) !== 1 ||
      Number(results?.[4]?.meta?.changes ?? 0) !== 1 ||
      Number(results?.[5]?.meta?.changes ?? 0) !== 1) {
    throw new Error("Atomic owner reconciliation commit is inconsistent.");
  }

  return {
    committed: true, replayed: false, approvalId: authorization.approvalId,
    taskId, effectId, resolution: authorization.resolution, state: target,
    reconciliationEventId: receiptEventId, leaseGeneration: lease.generation,
    committedAt: nowIso, taskResumed: false, retryScheduled: false, providerInvoked: false
  };
}
