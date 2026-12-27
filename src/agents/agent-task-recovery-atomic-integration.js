import { getAgent } from "./agent-registry.js";
import { getAgentTaskSideEffectOutcome } from "./agent-task-side-effect-outcome.js";
import {
  calculateRetryDelayMs,
  classifyExpiredTaskLease
} from "./agent-task-recovery-policy.js";
import { commitExpiredLeaseRecoveryWithAudit } from "./agent-task-recovery-atomic-commit.js";

function positiveTaskId(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error("taskId must be a positive integer.");
  }
  return value;
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("now must be a valid timestamp.");
  }
  return date.toISOString();
}

function requireLeaseToken(value) {
  if (typeof value !== "string" || value.length < 16 || value.length > 128) {
    throw new Error("Stored lease token is invalid.");
  }
  return value;
}

function requireCanonicalTimestamp(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error(field + " must be a valid timestamp.");
  }
  const normalized = new Date(value).toISOString();
  if (normalized !== value) {
    throw new Error(field + " must be canonical ISO-8601 UTC.");
  }
  return normalized;
}

/**
 * Derives an expired-lease decision from the task's durable side-effect journal,
 * then commits the fenced task transition and recovery audit row atomically.
 *
 * This is a standalone integration primitive. It is intentionally not wired to
 * the coordinator, routes, Queue, Cron, Worker entrypoints, or Production.
 */
export async function recoverExpiredAgentTaskLeaseWithAtomicAudit({
  db,
  taskId,
  agentId,
  now = Date.now(),
  baseDelayMs = 1000,
  maxDelayMs = 300000,
  random = Math.random,
  eventIdFactory
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }

  const id = positiveTaskId(taskId);
  if (typeof agentId !== "string" || !agentId.trim() || agentId.trim().length > 128) {
    throw new Error("agentId is invalid.");
  }
  const safeAgentId = agentId.trim();
  const nowIso = normalizeNow(now);
  const agent = getAgent(safeAgentId);
  if (!agent || !agent.enabled || !Number.isSafeInteger(agent.maxRetries) || agent.maxRetries < 0) {
    throw new Error("Agent retry policy is unavailable.");
  }

  const current = await db.prepare(`
    SELECT id, agent_role, status, recovery_state, attempts, lease_token,
      lease_generation, lease_expires_at
    FROM agent_tasks
    WHERE id = ?
    LIMIT 1
  `).bind(id).first();

  if (!current || current.agent_role !== safeAgentId) {
    return { recovered: false, reason: "task_not_found_or_agent_mismatch" };
  }
  if (current.status !== "processing" || current.recovery_state !== "ready") {
    return { recovered: false, reason: "task_not_recovery_eligible" };
  }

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
    return {
      recovered: false,
      reason: "lease_active",
      sideEffectOutcome: journalOutcome.outcome,
      effectCount: journalOutcome.effectCount,
      unresolvedEffectCount: journalOutcome.unresolvedEffectCount
    };
  }

  const leaseToken = requireLeaseToken(current.lease_token);
  const leaseExpiresAt = requireCanonicalTimestamp(current.lease_expires_at, "leaseExpiresAt");
  if (!Number.isSafeInteger(current.lease_generation) || current.lease_generation < 1) {
    throw new Error("Stored lease generation is invalid.");
  }
  if (!Number.isSafeInteger(current.attempts) || current.attempts < 1) {
    throw new Error("Stored task attempts are invalid.");
  }

  let nextAttemptAt = null;
  let delayMs = null;
  let reason = "task_not_recovery_eligible";

  if (decision.decision === "reclaim_ready") {
    delayMs = calculateRetryDelayMs({
      attempt: Math.max(1, current.attempts),
      baseDelayMs,
      maxDelayMs,
      random
    });
    nextAttemptAt = new Date(Date.parse(nowIso) + delayMs).toISOString();
    reason = "expired_lease_requires_side_effect_journal_and_retry_policy";
  } else if (decision.decision === "awaiting_reconciliation") {
    reason = "reconciliation_required";
  } else if (decision.decision !== "dead_letter") {
    throw new Error("Unsupported expired-lease recovery decision.");
  }

  const transition = {
    decision: decision.decision,
    reason,
    nextAttemptAt
  };
  const expected = {
    taskId: id,
    agentId: safeAgentId,
    leaseToken,
    leaseGeneration: current.lease_generation,
    leaseExpiresAt,
    attempts: current.attempts
  };
  const committed = await commitExpiredLeaseRecoveryWithAudit({
    db,
    expected,
    transition,
    now: nowIso,
    ...(eventIdFactory ? { eventIdFactory } : {})
  });

  if (!committed.committed) {
    return {
      recovered: false,
      reason: committed.reason,
      sideEffectOutcome: journalOutcome.outcome,
      effectCount: journalOutcome.effectCount,
      unresolvedEffectCount: journalOutcome.unresolvedEffectCount
    };
  }

  return {
    recovered: true,
    decision: decision.decision,
    retryScheduled: decision.decision === "reclaim_ready",
    sideEffectOutcome: journalOutcome.outcome,
    effectCount: journalOutcome.effectCount,
    unresolvedEffectCount: journalOutcome.unresolvedEffectCount,
    delayMs,
    nextAttemptAt,
    auditEventId: committed.eventId,
    leaseGeneration: committed.leaseGeneration
  };
}
