import { getAgent } from "./agent-registry.js";
import {
  calculateRetryDelayMs,
  classifyTaskFailure,
  classifyExpiredTaskLease
} from "./agent-task-recovery-policy.js";
import { getAgentTaskSideEffectOutcome } from "./agent-task-side-effect-outcome.js";

const MAX_CHECKPOINT_LENGTH = 16000;
const MAX_OUTPUT_LENGTH = 50000;
const MIN_LEASE_DURATION_MS = 1000;
const MAX_LEASE_DURATION_MS = 15 * 60 * 1000;

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function positiveId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return id;
}

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required.`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum length.`);
  }
  return normalized;
}

function timestamp(value, field = "now") {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`${field} must be a valid timestamp.`);
  }
  return date.toISOString();
}

function validateLeaseDuration(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < MIN_LEASE_DURATION_MS ||
    value > MAX_LEASE_DURATION_MS
  ) {
    throw new Error("leaseDurationMs must be between 1000 and 900000.");
  }
  return value;
}

function validateLeaseIdentity({ leaseToken, leaseGeneration } = {}) {
  const token = requiredText(leaseToken, "leaseToken", 128);
  if (token.length < 16) {
    throw new Error("leaseToken must contain at least 16 characters.");
  }
  if (!Number.isSafeInteger(leaseGeneration) || leaseGeneration < 1) {
    throw new Error("leaseGeneration must be a positive integer.");
  }
  return { token, generation: leaseGeneration };
}

function serializeJsonObject(value, field, maxLength) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${field} must be a JSON object.`);
  }
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${field} must be JSON serializable.`);
  }
  if (typeof serialized !== "string" || serialized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum size.`);
  }
  return serialized;
}

function createSecureLeaseToken(cryptoProvider = globalThis.crypto) {
  if (
    !cryptoProvider ||
    typeof cryptoProvider.getRandomValues !== "function"
  ) {
    throw new Error("A cryptographically secure random source is required.");
  }
  const bytes = new Uint8Array(32);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeTask(row) {
  if (!row) return null;
  let inputData = null;
  let outputData = null;
  let checkpoint = null;

  try { inputData = row.input_data ? JSON.parse(row.input_data) : null; } catch {}
  try { outputData = row.output_data ? JSON.parse(row.output_data) : null; } catch {}
  try { checkpoint = row.checkpoint_json ? JSON.parse(row.checkpoint_json) : null; } catch {}

  return {
    id: row.id,
    projectId: row.project_id,
    characterId: row.character_id,
    contentId: row.content_id,
    agentId: row.agent_role,
    taskType: row.task_type,
    inputData,
    outputData,
    status: row.status,
    priority: row.priority,
    attempts: row.attempts,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    recoveryState: row.recovery_state,
    nextAttemptAt: row.next_attempt_at,
    leaseGeneration: row.lease_generation,
    leaseExpiresAt: row.lease_expires_at,
    heartbeatAt: row.heartbeat_at,
    stageKey: row.stage_key,
    stageVersion: row.stage_version,
    checkpoint
  };
}

const LEASE_TASK_COLUMNS = `
  id, project_id, character_id, content_id, agent_role, task_type,
  input_data, output_data, status, priority, attempts, error_message,
  created_at, started_at, completed_at, recovery_state, next_attempt_at,
  lease_token, lease_generation, lease_expires_at, heartbeat_at, stage_key,
  stage_version, checkpoint_json
`;

async function readTask(db, taskId) {
  return db.prepare(`
    SELECT ${LEASE_TASK_COLUMNS}
    FROM agent_tasks
    WHERE id = ?
    LIMIT 1
  `).bind(taskId).first();
}

/**
 * Loads the complete durable task snapshot required by the recovery coordinator.
 * Lease credentials are deliberately excluded by normalizeTask.
 */
export async function getAgentTaskForRecovery({ db, taskId } = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  return normalizeTask(await readTask(db, id));
}

function assertChanged(result) {
  if (Number(result?.meta?.changes ?? 0) !== 1) {
    return false;
  }
  return true;
}

export async function claimAgentTaskWithLease({
  db,
  taskId,
  agentId,
  now = Date.now(),
  leaseDurationMs = 60000,
  tokenFactory = createSecureLeaseToken
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const agent = getAgent(safeAgentId);
  if (!agent || !agent.enabled) {
    throw new Error("Agent is unavailable.");
  }

  const nowIso = timestamp(now);
  const duration = validateLeaseDuration(leaseDurationMs);
  const expiresAt = new Date(Date.parse(nowIso) + duration).toISOString();
  const leaseToken = requiredText(tokenFactory(), "generated lease token", 128);
  if (leaseToken.length < 16) {
    throw new Error("Generated lease token must contain at least 16 characters.");
  }

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET
      status = 'processing',
      started_at = ?,
      attempts = attempts + 1,
      error_message = NULL,
      lease_token = ?,
      lease_expires_at = ?,
      heartbeat_at = ?,
      lease_generation = lease_generation + 1,
      recovery_state = 'ready',
      next_attempt_at = NULL
    WHERE
      id = ?
      AND agent_role = ?
      AND status = 'queued'
      AND recovery_state IN ('ready', 'retry_wait')
      AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
      AND attempts < ?
      AND (
        SELECT COUNT(*)
        FROM agent_tasks AS active_task
        WHERE active_task.agent_role = ?
          AND active_task.status = 'processing'
          AND active_task.lease_expires_at > ?
      ) < ?
  `).bind(
    nowIso, leaseToken, expiresAt, nowIso,
    id, safeAgentId, nowIso, agent.maxRetries + 1,
    safeAgentId, nowIso, agent.maxConcurrentTasks
  ).run();

  if (!assertChanged(result)) {
    return {
      claimed: false,
      reason: "task_not_claimable",
      task: normalizeTask(await readTask(db, id))
    };
  }

  const row = await readTask(db, id);
  if (!row || row.lease_token !== leaseToken) {
    throw new Error("Claimed task lease could not be verified.");
  }

  return {
    claimed: true,
    task: normalizeTask(row),
    lease: {
      token: leaseToken,
      generation: row.lease_generation,
      expiresAt: row.lease_expires_at
    }
  };
}

export async function heartbeatAgentTaskLease({
  db,
  taskId,
  agentId,
  leaseToken,
  leaseGeneration,
  now = Date.now(),
  leaseDurationMs = 60000
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const lease = validateLeaseIdentity({ leaseToken, leaseGeneration });
  const nowIso = timestamp(now);
  const duration = validateLeaseDuration(leaseDurationMs);
  const expiresAt = new Date(Date.parse(nowIso) + duration).toISOString();

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET heartbeat_at = ?, lease_expires_at = ?
    WHERE id = ?
      AND agent_role = ?
      AND status = 'processing'
      AND lease_token = ?
      AND lease_generation = ?
      AND lease_expires_at > ?
      AND (heartbeat_at IS NULL OR heartbeat_at <= ?)
      AND lease_expires_at <= ?
  `).bind(
    nowIso, expiresAt, id, safeAgentId,
    lease.token, lease.generation, nowIso, nowIso, expiresAt
  ).run();

  const renewed = assertChanged(result);
  return {
    renewed,
    expiresAt: renewed ? expiresAt : null
  };
}

export async function checkpointAgentTaskLease({
  db,
  taskId,
  agentId,
  leaseToken,
  leaseGeneration,
  stageKey,
  stageVersion,
  checkpoint,
  now = Date.now()
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const lease = validateLeaseIdentity({ leaseToken, leaseGeneration });
  const safeStageKey = requiredText(stageKey, "stageKey", 128);
  const safeStageVersion = requiredText(stageVersion, "stageVersion", 64);
  const serialized = serializeJsonObject(checkpoint, "checkpoint", MAX_CHECKPOINT_LENGTH);
  const nowIso = timestamp(now);

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET checkpoint_json = ?, stage_key = ?, stage_version = ?, heartbeat_at = ?
    WHERE id = ?
      AND agent_role = ?
      AND status = 'processing'
      AND lease_token = ?
      AND lease_generation = ?
      AND lease_expires_at > ?
      AND (heartbeat_at IS NULL OR heartbeat_at <= ?)
  `).bind(
    serialized, safeStageKey, safeStageVersion, nowIso,
    id, safeAgentId, lease.token, lease.generation, nowIso, nowIso
  ).run();

  return { checkpointed: assertChanged(result) };
}

export async function completeAgentTaskWithLease({
  db,
  taskId,
  agentId,
  leaseToken,
  leaseGeneration,
  outputData,
  now = Date.now()
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const lease = validateLeaseIdentity({ leaseToken, leaseGeneration });
  const serializedOutput = serializeJsonObject(outputData, "outputData", MAX_OUTPUT_LENGTH);
  const nowIso = timestamp(now);

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET status = 'completed',
      output_data = ?,
      error_message = NULL,
      completed_at = ?,
      lease_token = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL
    WHERE id = ?
      AND agent_role = ?
      AND status = 'processing'
      AND lease_token = ?
      AND lease_generation = ?
      AND lease_expires_at > ?
      AND NOT EXISTS (
        SELECT 1
        FROM agent_task_effects effect
        WHERE effect.task_id = agent_tasks.id
          AND effect.state IN ('prepared', 'dispatching', 'unknown')
      )
  `).bind(
    serializedOutput, nowIso, id, safeAgentId,
    lease.token, lease.generation, nowIso
  ).run();

  if (!assertChanged(result)) {
    throw new Error("Task cannot be completed: lease is stale, expired, not owned, or side-effect journal has unresolved effects.");
  }

  return {
    completed: true,
    task: normalizeTask(await readTask(db, id))
  };
}

export async function failAgentTaskWithLease({
  db,
  taskId,
  agentId,
  leaseToken,
  leaseGeneration,
  errorMessage,
  recoveryState = "awaiting_reconciliation",
  now = Date.now()
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const lease = validateLeaseIdentity({ leaseToken, leaseGeneration });
  const safeError = requiredText(errorMessage, "errorMessage", 1000);
  if (!["awaiting_reconciliation", "dead_letter"].includes(recoveryState)) {
    throw new Error("recoveryState must be awaiting_reconciliation or dead_letter.");
  }
  const nowIso = timestamp(now);

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET status = 'failed',
      error_message = ?,
      completed_at = ?,
      recovery_state = ?,
      lease_token = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL
    WHERE id = ?
      AND agent_role = ?
      AND status = 'processing'
      AND lease_token = ?
      AND lease_generation = ?
      AND lease_expires_at > ?
  `).bind(
    safeError, nowIso, recoveryState, id, safeAgentId,
    lease.token, lease.generation, nowIso
  ).run();

  if (!assertChanged(result)) {
    throw new Error("Task cannot be failed: lease is stale, expired, or not owned.");
  }

  return {
    failed: true,
    task: normalizeTask(await readTask(db, id))
  };
}


/**
 * Moves a currently leased task back to the queue only when a transient
 * failure is known not to have applied a non-idempotent side effect.
 * Ambiguous outcomes are deliberately routed to reconciliation instead.
 */
export async function scheduleAgentTaskRetryWithLease({
  db,
  taskId,
  agentId,
  leaseToken,
  leaseGeneration,
  errorMessage,
  now = Date.now(),
  baseDelayMs = 1000,
  maxDelayMs = 300000,
  random = Math.random
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const lease = validateLeaseIdentity({ leaseToken, leaseGeneration });
  const safeError = requiredText(errorMessage, "errorMessage", 1000);
  const agent = getAgent(safeAgentId);
  if (!agent || !agent.enabled) {
    throw new Error("Agent is unavailable.");
  }

  const nowIso = timestamp(now);
  const current = await readTask(db, id);
  if (
    !current ||
    current.agent_role !== safeAgentId ||
    current.status !== "processing" ||
    current.lease_token !== lease.token ||
    current.lease_generation !== lease.generation ||
    !(current.lease_expires_at > nowIso)
  ) {
    throw new Error("Task retry cannot be scheduled: lease is stale, expired, or not owned.");
  }

  // Retry safety is derived from durable evidence, never from caller input.
  const journalOutcome = await getAgentTaskSideEffectOutcome({ db, taskId: id });
  const classification = classifyTaskFailure({
    kind: "transient",
    sideEffectOutcome: journalOutcome.outcome
  });
  if (!classification.retryAllowed) {
    throw new Error("Task retry is unsafe: side-effect outcome requires reconciliation.");
  }

  const maxAttempts = agent.maxRetries + 1;
  if (current.attempts >= maxAttempts) {
    const terminal = await failAgentTaskWithLease({
      db,
      taskId: id,
      agentId: safeAgentId,
      leaseToken: lease.token,
      leaseGeneration: lease.generation,
      errorMessage: safeError,
      recoveryState: "dead_letter",
      now: nowIso
    });
    return { scheduled: false, deadLettered: true, task: terminal.task };
  }

  const delayMs = calculateRetryDelayMs({
    attempt: Math.max(1, current.attempts),
    baseDelayMs,
    maxDelayMs,
    random
  });
  const nextAttemptAt = new Date(Date.parse(nowIso) + delayMs).toISOString();

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET
      status = 'queued',
      recovery_state = 'retry_wait',
      next_attempt_at = ?,
      error_message = ?,
      completed_at = NULL,
      lease_token = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL
    WHERE id = ?
      AND agent_role = ?
      AND status = 'processing'
      AND lease_token = ?
      AND lease_generation = ?
      AND lease_expires_at > ?
      AND attempts < ?
      AND NOT EXISTS (
        SELECT 1
        FROM agent_task_effects effect
        WHERE effect.task_id = agent_tasks.id
          AND effect.state IN (
            'dispatching', 'unknown', 'applied', 'reconciled_applied'
          )
      )
  `).bind(
    nextAttemptAt, safeError, id, safeAgentId,
    lease.token, lease.generation, nowIso, maxAttempts
  ).run();

  if (!assertChanged(result)) {
    throw new Error("Task retry cannot be scheduled: lease changed, retry limit reached, or side-effect journal became unsafe.");
  }

  return {
    scheduled: true,
    deadLettered: false,
    delayMs,
    nextAttemptAt,
    sideEffectOutcome: journalOutcome.outcome,
    effectCount: journalOutcome.effectCount,
    unresolvedEffectCount: journalOutcome.unresolvedEffectCount,
    task: normalizeTask(await readTask(db, id))
  };
}


/**
 * Atomically fences an expired worker and moves the task to a safe next state.
 * Side-effect safety is derived from the durable journal, never caller input.
 * Ambiguous outcomes are quarantined for reconciliation, never re-enqueued.
 */
export async function recoverExpiredAgentTaskLease({
  db,
  taskId,
  agentId,
  now = Date.now(),
  baseDelayMs = 1000,
  maxDelayMs = 300000,
  random = Math.random
} = {}) {
  validateDatabase(db);
  const id = positiveId(taskId, "taskId");
  const safeAgentId = requiredText(agentId, "agentId");
  const nowIso = timestamp(now);
  const agent = getAgent(safeAgentId);
  if (!agent || !Number.isSafeInteger(agent.maxRetries) || agent.maxRetries < 0) {
    throw new Error("Agent retry policy is unavailable.");
  }

  const current = await readTask(db, id);
  if (!current || current.agent_role !== safeAgentId) {
    return { recovered: false, reason: "task_not_found_or_agent_mismatch" };
  }

  // Derive recovery safety only from the durable journal. A caller-supplied
  // outcome is intentionally not accepted at this boundary.
  const journalOutcome = await getAgentTaskSideEffectOutcome({ db, taskId: id });
  const decision = classifyExpiredTaskLease({
    status: current.status,
    leaseExpiresAt: current.lease_expires_at,
    now: nowIso,
    sideEffectOutcome: journalOutcome.outcome,
    attempts: current.attempts,
    maxAttempts: agent.maxRetries + 1
  });

  if (decision.decision === "lease_active") {
    return { recovered: false, reason: "lease_active", task: normalizeTask(current) };
  }

  const oldToken = requiredText(current.lease_token, "stored lease token", 128);
  const oldGeneration = current.lease_generation;
  if (!Number.isSafeInteger(oldGeneration) || oldGeneration < 1) {
    throw new Error("Stored lease generation is invalid.");
  }

  let nextAttemptAt = null;
  let delayMs = null;
  let nextStatus = "failed";
  let recoveryState = decision.decision;

  if (decision.decision === "reclaim_ready") {
    delayMs = calculateRetryDelayMs({
      attempt: Math.max(1, current.attempts),
      baseDelayMs,
      maxDelayMs,
      random
    });
    nextAttemptAt = new Date(Date.parse(nowIso) + delayMs).toISOString();
    nextStatus = "queued";
    recoveryState = "retry_wait";
  } else if (decision.decision === "awaiting_reconciliation") {
    recoveryState = "awaiting_reconciliation";
  } else if (decision.decision === "dead_letter") {
    recoveryState = "dead_letter";
  } else {
    throw new Error("Unsupported expired lease recovery decision.");
  }

  const message = decision.decision === "awaiting_reconciliation"
    ? "Expired lease has an ambiguous side-effect outcome; manual reconciliation required."
    : decision.decision === "dead_letter"
      ? "Expired lease exhausted the configured retry budget."
      : "Expired lease safely returned to the retry queue.";

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET status = ?,
      recovery_state = ?,
      next_attempt_at = ?,
      error_message = ?,
      completed_at = CASE WHEN ? = 'failed' THEN ? ELSE NULL END,
      lease_token = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL,
      lease_generation = lease_generation + 1
    WHERE id = ?
      AND agent_role = ?
      AND status = 'processing'
      AND lease_token = ?
      AND lease_generation = ?
      AND lease_expires_at <= ?
      AND attempts = ?
  `).bind(
    nextStatus, recoveryState, nextAttemptAt, message,
    nextStatus, nowIso, id, safeAgentId, oldToken,
    oldGeneration, nowIso, current.attempts
  ).run();

  if (!assertChanged(result)) {
    return {
      recovered: false,
      reason: "lease_changed_or_already_recovered",
      task: normalizeTask(await readTask(db, id))
    };
  }

  const updated = await readTask(db, id);
  if (!updated || updated.lease_token !== null ||
      updated.lease_generation !== oldGeneration + 1) {
    throw new Error("Recovered task fencing could not be verified.");
  }

  return {
    recovered: true,
    decision: decision.decision,
    retryScheduled: nextStatus === "queued",
    sideEffectOutcome: journalOutcome.outcome,
    effectCount: journalOutcome.effectCount,
    unresolvedEffectCount: journalOutcome.unresolvedEffectCount,
    delayMs,
    nextAttemptAt,
    task: normalizeTask(updated)
  };
}
