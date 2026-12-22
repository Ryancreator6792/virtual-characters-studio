import { inspectDurableTaskRecovery } from "./agent-task-recovery-inspection.js";
import { validateFreshManualResumeInspection } from "./owner-manual-resume-authorization-policy.js";
import { digestOwnerManualResumeInspection } from "./owner-manual-resume-authorization-issuance.js";
import { consumeOwnerManualResumeAuthorization } from "./owner-manual-resume-authorization-store.js";

function validOwner(principal) {
  return principal?.authenticated === true &&
    principal?.type === "owner" && principal?.id === "owner";
}
function validTaskId(value) {
  return Number.isSafeInteger(value) && value > 0;
}
function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date;
}

/**
 * Trusted server-side one-time consumption composition.
 *
 * The caller must pass the principal resolved from trusted Cloudflare Access
 * execution context. Authorization metadata, task state, recovery inspection,
 * and digest are loaded or derived here; caller-supplied snapshots are ignored.
 *
 * Consumption is fenced to the exact task snapshot in the same D1 batch as the
 * one-time authorization transition and append-only audit receipt. It records
 * authorization use only; it never resumes/retries a task or invokes execution.
 */
export async function consumeFreshOwnerManualResumeAuthorization({
  db,
  principal,
  authorizationId,
  taskId,
  now = Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!validOwner(principal)) {
    return Object.freeze({ consumed: false, reason: "verified_owner_required", executionInvoked: false });
  }
  if (!validTaskId(taskId) || typeof authorizationId !== "string" ||
      authorizationId.trim().length < 16 || authorizationId.trim().length > 128) {
    return Object.freeze({ consumed: false, reason: "authorization_request_invalid", executionInvoked: false });
  }
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    return Object.freeze({ consumed: false, reason: "authorization_storage_unavailable", executionInvoked: false });
  }

  const observedNow = normalizeNow(now);
  const at = observedNow.toISOString();
  let authorization;
  let currentTask;
  let inspection;
  try {
    authorization = await db.prepare(`
      SELECT authorization_id, owner_id, task_id, scope, inspection_digest,
             issued_at, expires_at, revoked_at, consumed_at
      FROM owner_manual_resume_authorizations
      WHERE authorization_id = ? AND owner_id = 'owner' AND task_id = ?
      LIMIT 1
    `).bind(authorizationId.trim(), taskId).first();
    if (!authorization || authorization.scope !== "manual_resume" ||
        authorization.owner_id !== "owner" || authorization.task_id !== taskId ||
        typeof authorization.inspection_digest !== "string" ||
        !/^[0-9a-f]{64}$/.test(authorization.inspection_digest) ||
        typeof authorization.expires_at !== "string" ||
        !Number.isFinite(Date.parse(authorization.expires_at)) ||
        authorization.expires_at <= at ||
        authorization.revoked_at !== null || authorization.consumed_at !== null) {
      return Object.freeze({ consumed: false, reason: "authorization_not_current", executionInvoked: false });
    }

    currentTask = await db.prepare(`
      SELECT id, status, recovery_state, lease_generation, updated_at
      FROM agent_tasks WHERE id = ? LIMIT 1
    `).bind(taskId).first();
    if (!currentTask) {
      return Object.freeze({ consumed: false, reason: "task_not_found", executionInvoked: false });
    }
    inspection = await inspectDurableTaskRecovery({ db, taskId, now: observedNow });
  } catch {
    return Object.freeze({ consumed: false, reason: "recovery_inspection_unavailable", executionInvoked: false });
  }

  const binding = validateFreshManualResumeInspection({
    inspection,
    currentTask,
    now: observedNow,
    maxAgeMs: 60_000
  });
  if (!binding.valid) {
    return Object.freeze({ consumed: false, reason: binding.reason, executionInvoked: false });
  }

  let freshDigest;
  try {
    freshDigest = await digestOwnerManualResumeInspection(inspection, cryptoProvider);
  } catch {
    return Object.freeze({ consumed: false, reason: "inspection_digest_unavailable", executionInvoked: false });
  }
  if (freshDigest !== authorization.inspection_digest) {
    return Object.freeze({ consumed: false, reason: "recovery_evidence_changed", executionInvoked: false });
  }

  let result;
  try {
    result = await consumeOwnerManualResumeAuthorization({
      db,
      principal,
      authorizationId: authorization.authorization_id,
      auditEventId: cryptoProvider.randomUUID(),
      taskId,
      inspectionDigest: freshDigest,
      expectedTaskSnapshot: {
        taskId: binding.taskId,
        status: binding.status,
        recoveryState: binding.recoveryState,
        leaseGeneration: binding.leaseGeneration,
        updatedAt: binding.taskUpdatedAt
      },
      now: observedNow
    });
  } catch {
    return Object.freeze({ consumed: false, reason: "authorization_consumption_failed", executionInvoked: false });
  }

  if (!result.consumed) {
    return Object.freeze({ consumed: false, reason: result.reason, executionInvoked: false });
  }
  return Object.freeze({
    consumed: true,
    authorizationId: result.authorizationId,
    taskId: result.taskId,
    consumedAt: result.consumedAt,
    auditRecorded: result.auditRecorded,
    taskResumed: false,
    taskExecution: false,
    queueDispatch: false,
    providerInvocation: false
  });
}
