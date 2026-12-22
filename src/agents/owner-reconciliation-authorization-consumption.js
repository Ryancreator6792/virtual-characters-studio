import { evaluateOwnerReconciliationAuthorization } from "./owner-reconciliation-authorization-policy.js";
import { consumeOwnerReconciliationApproval } from "./owner-reconciliation-approval-store.js";

/**
 * Isolated owner authorization + one-time approval-consumption boundary.
 *
 * principal MUST be the output of resolveOwnerAccessPrincipal using the
 * trusted Worker execution context. task/effect/approval MUST be loaded by the
 * trusted server-side caller; never pass request-body records here.
 *
 * This boundary only authorizes and consumes an approval. It deliberately
 * does not acquire a reconciliation lease, resolve an effect, mutate a task,
 * call a provider, enqueue work, or expose a route.
 */
export async function authorizeAndConsumeOwnerReconciliationApproval({
  db,
  principal,
  task,
  effect,
  approval,
  action,
  now = Date.now()
} = {}) {
  const authorization = evaluateOwnerReconciliationAuthorization({
    principal, task, effect, approval, action, now
  });

  if (!authorization.authorized) {
    return {
      authorized: false,
      consumed: false,
      reason: authorization.reason
    };
  }

  // The principal ID and exact action tuple are taken from the already
  // validated policy inputs. The storage statement repeats the tuple and
  // checks current expiry/revocation/consumption atomically to close the
  // policy-check/consume race.
  const consumption = await consumeOwnerReconciliationApproval({
    db,
    approvalId: authorization.approvalId,
    ownerId: principal.id,
    taskId: authorization.taskId,
    effectId: authorization.effectId,
    resolution: authorization.resolution,
    operationKey: effect.operationKey,
    requestFingerprint: effect.requestFingerprint,
    evidenceDigest: action.evidenceDigest,
    now
  });

  if (!consumption.consumed) {
    return {
      authorized: false,
      consumed: false,
      reason: consumption.reason
    };
  }

  return {
    authorized: true,
    consumed: true,
    reason: "owner_approval_consumed",
    approvalId: consumption.approvalId,
    taskId: consumption.taskId,
    effectId: consumption.effectId,
    resolution: consumption.resolution,
    consumedAt: consumption.consumedAt,
    audit: consumption.audit
  };
}
