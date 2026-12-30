import { evaluateAgentOrchestrationExecutionAdmission } from "./agent-orchestration-execution-admission.js";

const MAX_ATTEMPTS = 5;
const MIN_LEASE_MS = 5_000;
const MAX_LEASE_MS = 15 * 60_000;

function fail(message) {
  throw new Error("Orchestration execution claim: " + message);
}
function requiredText(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    fail(field + " is invalid.");
  }
  return value.trim();
}
function normalizeAttempt(row) {
  if (!row || typeof row.attempt_id !== "string" ||
      typeof row.plan_id !== "string" || typeof row.task_key !== "string" ||
      typeof row.assignment_id !== "string" || typeof row.agent_id !== "string" ||
      !Number.isSafeInteger(row.attempt_number) || row.attempt_number < 1 ||
      !Number.isSafeInteger(row.admission_event_version) || row.admission_event_version < 0 ||
      typeof row.lease_token !== "string" || !row.lease_token ||
      !Number.isSafeInteger(row.lease_generation) || row.lease_generation < 1 ||
      typeof row.lease_expires_at !== "string" ||
      !["claimed", "running", "completed", "failed", "cancelled", "lease_expired"].includes(row.status)) {
    fail("persisted attempt record is invalid.");
  }
  return {
    attemptId: row.attempt_id,
    planId: row.plan_id,
    taskId: row.task_key,
    assignmentId: row.assignment_id,
    agentId: row.agent_id,
    attemptNumber: row.attempt_number,
    idempotencyKey: row.idempotency_key,
    admissionEventVersion: row.admission_event_version,
    leaseToken: row.lease_token,
    leaseGeneration: row.lease_generation,
    leaseExpiresAt: row.lease_expires_at,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Atomically claims one admitted task. Admission is recomputed from supplied
 * verified readbacks; the database insert fences the event-stream version,
 * deadline, persisted assignment, idempotency key and active-lease uniqueness.
 * No task code, tool, Queue, provider, or external effect is invoked.
 */
export async function claimAgentOrchestrationTask({
  db,
  planReadback,
  progressReadback,
  assignmentReadback,
  assignmentEventsReadback,
  idempotencyKey,
  now = Date.now(),
  leaseDurationMs = 60_000,
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    fail("a D1 database with atomic batch support is required.");
  }
  if (!Number.isSafeInteger(now) || now < 0 ||
      !Number.isSafeInteger(leaseDurationMs) ||
      leaseDurationMs < MIN_LEASE_MS || leaseDurationMs > MAX_LEASE_MS) {
    fail("trusted time or lease duration is invalid.");
  }
  const key = requiredText(idempotencyKey, "idempotencyKey");
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    fail("a secure UUID provider is required.");
  }
  const admission = evaluateAgentOrchestrationExecutionAdmission({
    planReadback, progressReadback, assignmentReadback,
    assignmentEventsReadback, now
  });
  if (key.length > 256) fail("idempotencyKey exceeds the supported length.");

  const attemptId = cryptoProvider.randomUUID();
  const leaseToken = cryptoProvider.randomUUID();
  if (![attemptId, leaseToken].every(value =>
    typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value))) {
    fail("secure attempt or lease identity generation failed.");
  }
  const leaseExpiresAt = new Date(now + leaseDurationMs).toISOString();
  const expiredAt = new Date(now).toISOString();

  const existing = await db.prepare(`
    SELECT attempt_id, plan_id, task_key, assignment_id, agent_id,
      attempt_number, idempotency_key, admission_event_version, lease_token,
      lease_generation, lease_expires_at, status, created_at, updated_at
    FROM agent_orchestration_attempts
    WHERE plan_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(admission.planId, key).first();
  if (existing) {
    const attempt = normalizeAttempt(existing);
    if (attempt.taskId !== admission.taskId ||
        attempt.assignmentId !== admission.assignmentId ||
        attempt.agentId !== admission.agentId) {
      fail("idempotency key conflicts with a different task claim.");
    }
    return { created: false, reused: true, attempt,
      safety: { taskClaimed: true, dispatched: false, executed: false, toolInvoked: false, externalProviderCalls: false } };
  }

  const expire = db.prepare(`
    UPDATE agent_orchestration_attempts
    SET status = 'lease_expired', updated_at = ?
    WHERE plan_id = ? AND task_key = ?
      AND status IN ('claimed', 'running') AND lease_expires_at <= ?
  `).bind(expiredAt, admission.planId, admission.taskId, expiredAt);
  const insert = db.prepare(`
    INSERT INTO agent_orchestration_attempts (
      attempt_id, plan_id, task_key, assignment_id, agent_id, attempt_number,
      idempotency_key, admission_event_version, lease_token, lease_generation,
      lease_expires_at, status
    )
    SELECT ?, ?, ?, ?, ?, COALESCE((
      SELECT MAX(attempt_number) + 1 FROM agent_orchestration_attempts
      WHERE plan_id = ? AND task_key = ?
    ), 1), ?, ?, ?, COALESCE((
      SELECT MAX(lease_generation) + 1 FROM agent_orchestration_attempts
      WHERE plan_id = ? AND task_key = ?
    ), 1), ?, 'claimed'
    WHERE EXISTS (
      SELECT 1 FROM agent_orchestration_plans
      WHERE id = ? AND status IN ('planned', 'running') AND deadline_at > ?
    )
    AND EXISTS (
      SELECT 1 FROM agent_orchestration_assignments
      WHERE assignment_id = ? AND plan_id = ? AND task_key = ?
        AND agent_id = ? AND contract_json = ?
    )
    AND COALESCE((
      SELECT MAX(event_sequence) FROM agent_orchestration_events WHERE plan_id = ?
    ), 0) = ?
    AND NOT EXISTS (
      SELECT 1 FROM agent_orchestration_attempts
      WHERE plan_id = ? AND task_key = ? AND status IN ('claimed', 'running')
    )
    AND COALESCE((
      SELECT MAX(attempt_number) FROM agent_orchestration_attempts
      WHERE plan_id = ? AND task_key = ?
    ), 0) < ?
  `).bind(
    attemptId, admission.planId, admission.taskId, admission.assignmentId,
    admission.agentId, admission.planId, admission.taskId, key,
    admission.verifiedProgressVersion, leaseToken, admission.planId,
    admission.taskId, leaseExpiresAt, admission.planId, expiredAt,
    admission.assignmentId, admission.planId, admission.taskId,
    admission.agentId, JSON.stringify(admission.executionContract),
    admission.planId, admission.verifiedProgressVersion,
    admission.planId, admission.taskId, admission.planId, admission.taskId,
    MAX_ATTEMPTS
  );
  await db.batch([expire, insert]);

  const stored = await db.prepare(`
    SELECT attempt_id, plan_id, task_key, assignment_id, agent_id,
      attempt_number, idempotency_key, admission_event_version, lease_token,
      lease_generation, lease_expires_at, status, created_at, updated_at
    FROM agent_orchestration_attempts
    WHERE plan_id = ? AND task_key = ? AND idempotency_key = ? LIMIT 1
  `).bind(admission.planId, admission.taskId, key).first();
  if (!stored) {
    fail("claim was rejected by a changed event version, active lease, deadline, assignment, or retry budget.");
  }
  const attempt = normalizeAttempt(stored);
  if (attempt.attemptId !== attemptId || attempt.leaseToken !== leaseToken ||
      attempt.status !== "claimed" ||
      attempt.admissionEventVersion !== admission.verifiedProgressVersion) {
    fail("persisted claim does not match the requested fenced attempt.");
  }
  return { created: true, reused: false, attempt,
    safety: { taskClaimed: true, dispatched: false, executed: false, toolInvoked: false, externalProviderCalls: false } };
}

/** Read-only lookup for durable execution-attempt evidence. */
export async function getAgentOrchestrationAttempt({ db, planId, taskId, attemptId } = {}) {
  if (!db || typeof db.prepare !== "function") fail("a D1 database is required.");
  const plan = requiredText(planId, "planId");
  const task = requiredText(taskId, "taskId", 96);
  const id = requiredText(attemptId, "attemptId", 96);
  const row = await db.prepare(`
    SELECT attempt_id, plan_id, task_key, assignment_id, agent_id,
      attempt_number, idempotency_key, admission_event_version, lease_token,
      lease_generation, lease_expires_at, status, created_at, updated_at
    FROM agent_orchestration_attempts
    WHERE plan_id = ? AND task_key = ? AND attempt_id = ? LIMIT 1
  `).bind(plan, task, id).first();
  return row ? normalizeAttempt(row) : null;
}
