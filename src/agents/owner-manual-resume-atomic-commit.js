import { evaluateOwnerManualResumeEligibility } from "./owner-manual-resume-eligibility-evaluator.js";
import { digestOwnerManualResumeInspection } from "./owner-manual-resume-authorization-issuance.js";

function assertDatabase(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
}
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
function timestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function changed(result) {
  return Number(result?.meta?.changes ?? 0);
}
async function stableIds(authorizationId, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A cryptographic SHA-256 implementation is required.");
  }
  const hash = async label => {
    const bytes = new TextEncoder().encode("vcs-owner-manual-resume-v1:" + label + ":" + authorizationId);
    const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest).slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  };
  return { eventId: await hash("lifecycle"), auditEventId: await hash("audit") };
}
function snapshots(inspection) {
  return {
    effects: JSON.stringify(inspection.evidence.effects.map(effect => ({
      effectId: effect.effectId,
      state: effect.state,
      operationType: effect.operationType,
      attemptGeneration: effect.attemptGeneration,
      lastLeaseGeneration: effect.lastLeaseGeneration,
      createdAt: effect.createdAt,
      updatedAt: effect.updatedAt,
      resolvedAt: effect.resolvedAt
    }))),
    commits: JSON.stringify(inspection.commits.outcomes.map(receipt => ({
      effectId: receipt.effectId,
      resolution: receipt.resolution,
      leaseGeneration: receipt.leaseGeneration,
      committedAt: receipt.committedAt
    })))
  };
}
function receiptResult(row, replayed) {
  return Object.freeze({
    committed: true,
    replayed,
    authorizationId: row.authorization_id,
    taskId: Number(row.task_id),
    eventId: row.event_id,
    outboxDedupeKey: row.dedupe_key,
    committedAt: row.committed_at,
    taskQueued: true,
    taskResumed: false,
    queuePublished: false,
    taskExecution: false,
    providerInvocation: false
  });
}
async function findReceipt(db, authorizationId) {
  return db.prepare(`
    SELECT authorization.authorization_id, authorization.task_id,
           event.event_id, outbox.dedupe_key, event.created_at AS committed_at
    FROM owner_manual_resume_authorizations authorization
    JOIN agent_task_events event
      ON event.task_id = authorization.task_id
     AND event.event_type = 'owner_manual_resume_committed'
     AND event.correlation_id = authorization.authorization_id
    JOIN agent_task_outbox outbox
      ON outbox.event_id = event.event_id
     AND outbox.task_id = event.task_id
     AND outbox.event_type = 'agent_task_dispatch'
    JOIN owner_manual_resume_authorization_audit audit
      ON audit.authorization_id = authorization.authorization_id
     AND audit.event_type = 'consumed'
     AND audit.event_at = authorization.consumed_at
    WHERE authorization.authorization_id = ?
      AND authorization.owner_id = 'owner'
      AND authorization.scope = 'manual_resume'
      AND authorization.consumed_at = event.created_at
    LIMIT 1
  `).bind(authorizationId).first();
}

/**
 * Atomically consumes one owner authorization, transitions the exact inspected
 * task snapshot, appends its lifecycle event, creates the dispatch outbox row,
 * and records the immutable authorization audit receipt.
 *
 * This persistence primitive does not publish Queue messages or execute tasks.
 * Queue publication remains exclusively owned by the existing outbox relay.
 */
export async function commitOwnerManualResume({
  db, principal, authorizationId, inspection, now = Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  assertDatabase(db);
  if (principal?.authenticated !== true || principal?.type !== "owner" || principal?.id !== "owner") {
    return Object.freeze({ committed: false, reason: "verified_owner_required", executionInvoked: false });
  }
  const id = requiredText(authorizationId, "authorizationId", 128);
  if (id.length < 16) throw new Error("authorizationId is invalid.");
  const at = timestamp(now);
  const eligibility = evaluateOwnerManualResumeEligibility({ inspection, now: at });
  if (!eligibility.policyEligible) {
    return Object.freeze({ committed: false, reason: eligibility.reason, executionInvoked: false });
  }
  if (inspection.taskId !== eligibility.taskId) {
    return Object.freeze({ committed: false, reason: "inspection_task_mismatch", executionInvoked: false });
  }
  const digest = await digestOwnerManualResumeInspection(inspection, cryptoProvider);
  const { eventId, auditEventId } = await stableIds(id, cryptoProvider);
  const dedupeKey = "owner-manual-resume-v1:" + eventId;
  const task = inspection.task;
  const evidence = snapshots(inspection);
  const details = JSON.stringify({
    version: 1,
    authorizationId: id,
    inspectionDigest: digest,
    transition: "failed_awaiting_reconciliation_to_queued_ready"
  });
  const payload = JSON.stringify({ version: 1, taskId: inspection.taskId, eventId });

  const authorization = await db.prepare(`
    SELECT authorization_id, owner_id, task_id, scope, inspection_digest,
           expires_at, revoked_at, consumed_at
    FROM owner_manual_resume_authorizations
    WHERE authorization_id = ? AND owner_id = 'owner' AND task_id = ?
    LIMIT 1
  `).bind(id, inspection.taskId).first();
  if (!authorization || authorization.scope !== "manual_resume" ||
      authorization.inspection_digest !== digest || authorization.revoked_at !== null ||
      authorization.expires_at <= at) {
    const prior = await findReceipt(db, id);
    if (prior && authorization?.consumed_at === prior.committed_at) return receiptResult(prior, true);
    return Object.freeze({ committed: false, reason: "authorization_not_current_or_digest_mismatch", executionInvoked: false });
  }
  if (authorization.consumed_at !== null) {
    const prior = await findReceipt(db, id);
    return prior ? receiptResult(prior, true) :
      Object.freeze({ committed: false, reason: "authorization_already_consumed_without_valid_receipt", executionInvoked: false });
  }

  const taskPredicate = `
    id = ? AND agent_role = ? AND task_type = ?
    AND status = 'failed' AND recovery_state = 'awaiting_reconciliation'
    AND lease_generation = ? AND attempts = ? AND updated_at = ?
    AND recovery_transition_id IS NULL
    AND lease_token IS NULL
    AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
    AND stage_key IS ? AND stage_version IS ? AND checkpoint_json IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM agent_task_reconciliation_leases lease
      WHERE lease.task_id = agent_tasks.id
        AND lease.lease_token IS NOT NULL AND lease.expires_at > ?
    )
    AND NOT EXISTS (
      SELECT 1 FROM owner_reconciliation_approvals approval
      WHERE approval.task_id = agent_tasks.id
        AND approval.consumed_at IS NULL AND approval.revoked_at IS NULL
    )
    AND (SELECT COUNT(*) FROM agent_task_effects effect
         WHERE effect.task_id = agent_tasks.id) = json_array_length(?)
    AND NOT EXISTS (
      SELECT 1 FROM json_each(?) expected
      LEFT JOIN agent_task_effects effect
        ON effect.id = json_extract(expected.value, '$.effectId')
       AND effect.task_id = agent_tasks.id
      WHERE effect.id IS NULL
         OR effect.state IS NOT json_extract(expected.value, '$.state')
         OR effect.operation_type IS NOT json_extract(expected.value, '$.operationType')
         OR effect.attempt_generation IS NOT json_extract(expected.value, '$.attemptGeneration')
         OR effect.last_lease_generation IS NOT json_extract(expected.value, '$.lastLeaseGeneration')
         OR effect.created_at IS NOT json_extract(expected.value, '$.createdAt')
         OR effect.updated_at IS NOT json_extract(expected.value, '$.updatedAt')
         OR effect.resolved_at IS NOT json_extract(expected.value, '$.resolvedAt')
    )
    AND (SELECT COUNT(*) FROM owner_reconciliation_resolution_commits receipt
         WHERE receipt.task_id = agent_tasks.id) = json_array_length(?)
    AND NOT EXISTS (
      SELECT 1 FROM json_each(?) expected
      LEFT JOIN owner_reconciliation_resolution_commits receipt
        ON receipt.task_id = agent_tasks.id
       AND receipt.effect_id = json_extract(expected.value, '$.effectId')
      WHERE receipt.effect_id IS NULL
         OR receipt.resolution IS NOT json_extract(expected.value, '$.resolution')
         OR receipt.lease_generation IS NOT json_extract(expected.value, '$.leaseGeneration')
         OR receipt.committed_at IS NOT json_extract(expected.value, '$.committedAt')
    )
    AND NOT EXISTS (
      SELECT 1 FROM agent_task_effects effect
      WHERE effect.task_id = agent_tasks.id
        AND (
          effect.state NOT IN ('not_applied', 'reconciled_not_applied')
          OR (effect.state = 'not_applied' AND EXISTS (
            SELECT 1 FROM owner_reconciliation_resolution_commits receipt
            WHERE receipt.task_id = effect.task_id AND receipt.effect_id = effect.id
          ))
          OR (effect.state = 'reconciled_not_applied' AND (
            SELECT COUNT(*) FROM owner_reconciliation_resolution_commits receipt
            WHERE receipt.task_id = effect.task_id AND receipt.effect_id = effect.id
              AND receipt.resolution = 'not_applied'
          ) <> 1)
        )
    )
  `;
  const predicateValues = [
    inspection.taskId, task.agentRole, task.taskType, task.leaseGeneration,
    task.attempts, task.updatedAt, at, task.checkpoint.stageKey,
    task.checkpoint.stageVersion, at,
    evidence.effects, evidence.effects, evidence.commits, evidence.commits
  ];

  const consume = db.prepare(`
    UPDATE owner_manual_resume_authorizations
    SET consumed_at = ?, consumed_by = 'owner'
    WHERE authorization_id = ? AND owner_id = 'owner' AND task_id = ?
      AND scope = 'manual_resume' AND inspection_digest = ?
      AND expires_at > ? AND revoked_at IS NULL AND consumed_at IS NULL
      AND EXISTS (SELECT 1 FROM agent_tasks WHERE ${taskPredicate})
  `).bind(at, id, inspection.taskId, digest, at, ...predicateValues);

  const transition = db.prepare(`
    UPDATE agent_tasks
    SET status = 'queued', recovery_state = 'ready', next_attempt_at = NULL,
        completed_at = NULL, error_message = NULL,
        lease_token = NULL, lease_expires_at = NULL, heartbeat_at = NULL,
        lease_generation = lease_generation + 1, updated_at = ?
    WHERE ${taskPredicate}
      AND EXISTS (
        SELECT 1 FROM owner_manual_resume_authorizations
        WHERE authorization_id = ? AND task_id = ? AND consumed_at = ?
          AND inspection_digest = ?
      )
  `).bind(at, ...predicateValues, id, inspection.taskId, at, digest);

  const event = db.prepare(`
    INSERT INTO agent_task_events
      (event_id, task_id, event_type, lease_generation, stage_key, correlation_id, details_json, created_at)
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM agent_tasks task
      JOIN owner_manual_resume_authorizations authorization
        ON authorization.task_id = task.id
      WHERE task.id = ? AND task.status = 'queued' AND task.recovery_state = 'ready'
        AND task.updated_at = ? AND task.lease_generation = ?
        AND authorization.authorization_id = ? AND authorization.consumed_at = ?
    ) THEN ? ELSE NULL END,
    ?, 'owner_manual_resume_committed', ?, NULL, ?, ?, ?
  `).bind(inspection.taskId, at, task.leaseGeneration + 1, id, at,
    eventId, inspection.taskId, task.leaseGeneration + 1, id, details, at);

  const outbox = db.prepare(`
    INSERT INTO agent_task_outbox
      (event_id, task_id, dedupe_key, event_type, payload_json, available_at, created_at)
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM agent_task_events event
      JOIN owner_manual_resume_authorizations authorization
        ON authorization.task_id = event.task_id
      WHERE event.event_id = ? AND event.task_id = ? AND event.event_type = 'owner_manual_resume_committed'
        AND authorization.authorization_id = ? AND authorization.consumed_at = ?
    ) THEN ? ELSE NULL END,
    ?, ?, 'agent_task_dispatch', ?, ?, ?
  `).bind(eventId, inspection.taskId, id, at, eventId,
    inspection.taskId, dedupeKey, payload, at, at);

  const audit = db.prepare(`
    INSERT INTO owner_manual_resume_authorization_audit
      (event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at)
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM agent_task_outbox outbox
      JOIN owner_manual_resume_authorizations authorization
        ON authorization.authorization_id = ?
      WHERE outbox.event_id = ? AND outbox.task_id = ?
        AND outbox.dedupe_key = ? AND authorization.consumed_at = ?
    ) THEN ? ELSE NULL END,
    ?, 'owner', ?, ?, 'consumed', ?
  `).bind(id, eventId, inspection.taskId, dedupeKey, at,
    auditEventId, id, inspection.taskId, digest, at);

  let results;
  try {
    results = await db.batch([consume, transition, event, outbox, audit]);
  } catch (error) {
    const prior = await findReceipt(db, id);
    if (prior) return receiptResult(prior, true);
    throw error;
  }
  if (results.length !== 5 || results.some((result, index) => changed(result) !== 1)) {
    const prior = await findReceipt(db, id);
    if (prior) return receiptResult(prior, true);
    throw new Error("Atomic owner manual-resume commit returned an inconsistent receipt.");
  }
  const prior = await findReceipt(db, id);
  if (!prior || prior.event_id !== eventId || prior.dedupe_key !== dedupeKey) {
    throw new Error("Atomic owner manual-resume post-commit verification failed.");
  }
  return receiptResult(prior, false);
}
