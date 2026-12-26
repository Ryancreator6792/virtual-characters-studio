import { verifyAgentTaskRecoveryEvidence } from "./agent-task-recovery-evidence-integrity.js";
import { getAgent, AGENT_REGISTRY_VERSION } from "./agent-registry.js";
import { DURABLE_AGENT_TASK_ALLOWLIST } from "./agent-task-durable-allowlist.js";
import { DURABLE_TASK_RESUME_POLICIES, DURABLE_TASK_RESUME_POLICY_VERSION } from "./agent-task-resume-policy-registry.js";

function positiveTaskId(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error("taskId must be a positive integer.");
  return value;
}
function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("A read-only database with prepared statements is required.");
}
function rows(result) {
  return Array.isArray(result?.results) ? result.results : [];
}

async function sha256Hex(value, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") return null;
  const digest = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function inspectBudgetReservations({ db, taskId, effects, observedAt, cryptoProvider }) {
  let result;
  try {
    result = await db.prepare(`
      SELECT id, budget_id, request_key, reserved_amount_usd, actual_cost_usd,
             status, created_at, updated_at
      FROM ai_budget_reservations WHERE task_id = ? ORDER BY id ASC
    `).bind(taskId).all();
  } catch {
    return { status: "unavailable", observedAt, count: 0, matchedCount: 0, unmatchedCount: 0,
      reservedCount: 0, completedCount: 0, releasedCount: 0, byEffect: [], unmatched: [] };
  }
  const reservations = rows(result);
  const present = item => ({ reservationId: item.id, budgetId: item.budget_id,
    reservedAmountUsd: item.reserved_amount_usd, actualCostUsd: item.actual_cost_usd ?? null,
    status: item.status, createdAt: item.created_at, updatedAt: item.updated_at });
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    return { status: "identity_unavailable", observedAt, count: reservations.length, matchedCount: 0,
      unmatchedCount: reservations.length, reservedCount: reservations.filter(x => x.status === "reserved").length,
      completedCount: reservations.filter(x => x.status === "completed").length,
      releasedCount: reservations.filter(x => x.status === "released").length, byEffect: [],
      unmatched: reservations.map(present) };
  }
  const used = new Set();
  const byEffect = [];
  for (const effect of effects) {
    const digest = await sha256Hex(effect.operation_key, cryptoProvider);
    const expectedKey = digest ? `effect:v1:${taskId}:${digest}` : null;
    const matches = expectedKey ? reservations.filter(item => item.request_key === expectedKey) : [];
    for (const item of matches) used.add(item.id);
    byEffect.push({ effectId: effect.id, reservations: matches.map(present) });
  }
  const unmatched = reservations.filter(item => !used.has(item.id)).map(present);
  return { status: "available", observedAt, count: reservations.length,
    matchedCount: reservations.length - unmatched.length, unmatchedCount: unmatched.length,
    reservedCount: reservations.filter(x => x.status === "reserved").length,
    completedCount: reservations.filter(x => x.status === "completed").length,
    releasedCount: reservations.filter(x => x.status === "released").length, byEffect, unmatched };
}
async function inspectCheckpointMetadata(task, cryptoProvider) {
  const raw = task.checkpoint_json ?? null;
  const stageKey = task.stage_key ?? null;
  const stageVersion = task.stage_version ?? null;
  if (raw === null) {
    return {
      present: false,
      valid: stageKey === null && stageVersion === null,
      stageKey,
      stageVersion,
      digest: null
    };
  }
  if (typeof raw !== "string" || !raw.length || raw.length > 16000 ||
      typeof stageKey !== "string" || !stageKey.trim() ||
      typeof stageVersion !== "string" || !stageVersion.trim()) {
    return { present: true, valid: false, stageKey, stageVersion, digest: null };
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch {
    return { present: true, valid: false, stageKey, stageVersion, digest: null };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { present: true, valid: false, stageKey, stageVersion, digest: null };
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    return { present: true, valid: false, stageKey, stageVersion, digest: null };
  }
  const digest = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return {
    present: true,
    valid: true,
    stageKey,
    stageVersion,
    digest: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
  };
}

function executionPolicySnapshot(task) {
  const agent = getAgent(task.agent_role);
  const taskPolicy = DURABLE_TASK_RESUME_POLICIES[task.task_type];
  return {
    registryVersion: AGENT_REGISTRY_VERSION,
    resumePolicyVersion: DURABLE_TASK_RESUME_POLICY_VERSION,
    agentEnabled: agent?.enabled === true,
    agentMaxRetries: Number.isSafeInteger(agent?.maxRetries) ? agent.maxRetries : null,
    maxAttempts: Number.isSafeInteger(agent?.maxRetries) ? agent.maxRetries + 1 : null,
    durableExecutorAllowed: DURABLE_AGENT_TASK_ALLOWLIST[task.task_type] === task.agent_role,
    restartSafeWithoutCheckpoint: taskPolicy?.restartSafeWithoutCheckpoint === true,
    checkpointResumeEnabled: taskPolicy?.checkpointResumeEnabled === true
  };
}

/**
 * Bounded, read-only recovery inspection.
 *
 * Reads task/effect history, reconciliation lease metadata, owner approval
 * state, and immutable resolution receipts. It never reads lease credentials,
 * task payloads, or provider data, and never writes, claims, renews, releases,
 * resumes, retries, enqueues, or invokes a provider.
 */
export async function inspectDurableTaskRecovery({ db, taskId, now = Date.now() } = {}) {
  validateDatabase(db);
  const id = positiveTaskId(taskId);
  const observedAt = normalizeNow(now);

  const task = await db.prepare(`
    SELECT id, agent_role, task_type, status, recovery_state, attempts, next_attempt_at,
           lease_generation, lease_expires_at,
           CASE WHEN lease_token IS NOT NULL THEN 1 ELSE 0 END AS has_lease_token,
           recovery_transition_id, stage_key, stage_version, checkpoint_json,
           created_at, updated_at
    FROM agent_tasks WHERE id = ? LIMIT 1
  `).bind(id).first();

  if (!task) {
    return {
      taskId: id, observedAt, classification: "task_not_found",
      safeToResume: false, executionInvoked: false,
      evidence: { verified: false, effectCount: 0, auditCount: 0, issues: [{ code: "task_not_found" }] },
      sections: { task: { source: "agent_tasks", observedAt, records: 0 },
        effects: { source: "agent_task_effects + agent_task_effect_events", observedAt, records: 0 },
        reconciliationLease: { source: "agent_task_reconciliation_leases", observedAt, records: 0 },
        approvals: { source: "owner_reconciliation_approvals", observedAt, records: 0 },
        budgetReservations: { source: "ai_budget_reservations", observedAt, status: "not_queried", records: 0 },
        commits: { source: "owner_reconciliation_resolution_commits", observedAt, records: 0 } }
    };
  }

  const [evidence, effectsResult, lease, approvalsResult, commitsResult, checkpoint] = await Promise.all([
    verifyAgentTaskRecoveryEvidence({ db, taskId: id }),
    db.prepare(`
      SELECT id, operation_key, state, operation_type, attempt_generation, last_lease_generation,
             created_at, updated_at, resolved_at
      FROM agent_task_effects WHERE task_id = ? ORDER BY id ASC
    `).bind(id).all(),
    db.prepare(`
      SELECT actor_id, generation, expires_at, updated_at
      FROM agent_task_reconciliation_leases WHERE task_id = ? LIMIT 1
    `).bind(id).first(),
    db.prepare(`
      SELECT approval_id, resolution, expires_at, consumed_at, revoked_at
      FROM owner_reconciliation_approvals WHERE task_id = ? ORDER BY created_at ASC
    `).bind(id).all(),
    db.prepare(`
      SELECT effect_id, resolution, lease_generation, committed_at
      FROM owner_reconciliation_resolution_commits WHERE task_id = ? ORDER BY committed_at ASC
    `).bind(id).all(),
    inspectCheckpointMetadata(task, globalThis.crypto)
  ]);

  const effects = rows(effectsResult);
  const budgetReservations = await inspectBudgetReservations({ db, taskId: id, effects, observedAt, cryptoProvider: globalThis.crypto });
  const approvals = rows(approvalsResult);
  const commits = rows(commitsResult);
  const unknownEffectCount = effects.filter(effect => effect.state === "unknown").length;
  const activeLease = Boolean(lease?.expires_at && Date.parse(lease.expires_at) > Date.parse(observedAt));
  const pendingApprovalCount = approvals.filter(item =>
    !item.consumed_at && !item.revoked_at && Date.parse(item.expires_at) > Date.parse(observedAt)
  ).length;

  let classification = "no_recovery_action_indicated";
  if (!evidence.verified) classification = "evidence_invalid_manual_review_required";
  else if (commits.length > 0) classification = "reconciliation_committed_task_not_resumed";
  else if (task.status === "failed" && task.recovery_state === "awaiting_reconciliation" && unknownEffectCount > 0) {
    classification = activeLease ? "reconciliation_lease_active" : "owner_reconciliation_review_required";
  } else if (task.recovery_state === "retry_wait") classification = "retry_wait_separate_policy_required";
  else if (task.recovery_state === "dead_letter") classification = "dead_letter_manual_review_required";
  else if (task.status === "processing" && task.lease_expires_at && Date.parse(task.lease_expires_at) <= Date.parse(observedAt)) {
    classification = "execution_lease_expired_inspection_required";
  }

  return {
    taskId: id,
    observedAt,
    classification,
    safeToResume: false,
    executionInvoked: false,
    task: {
      agentRole: task.agent_role,
      taskType: task.task_type,
      status: task.status,
      recoveryState: task.recovery_state,
      leaseGeneration: task.lease_generation,
      recoveryTransitionId: task.recovery_transition_id,
      attempts: task.attempts,
      lease: {
        hasToken: Number(task.has_lease_token) === 1,
        active: Boolean(task.lease_expires_at && Date.parse(task.lease_expires_at) > Date.parse(observedAt)),
        expiresAt: task.lease_expires_at ?? null
      },
      checkpoint,
      nextAttemptAt: task.next_attempt_at,
      createdAt: task.created_at,
      updatedAt: task.updated_at
    },
    evidence: {
      verified: evidence.verified,
      effectCount: evidence.effectCount,
      auditCount: evidence.auditCount,
      unknownEffectCount,
      effects: effects.map(effect => ({
        effectId: effect.id,
        state: effect.state,
        operationType: effect.operation_type ?? null,
        attemptGeneration: effect.attempt_generation ?? null,
        lastLeaseGeneration: effect.last_lease_generation ?? null,
        createdAt: effect.created_at ?? null,
        updatedAt: effect.updated_at ?? null,
        resolvedAt: effect.resolved_at ?? null
      })),
      issues: evidence.issues,
      fingerprintInput: evidence.fingerprintInput
    },
    executionPolicy: executionPolicySnapshot(task),
    reconciliationLease: {
      present: Boolean(lease),
      active: activeLease,
      actorId: lease?.actor_id ?? null,
      generation: lease?.generation ?? null,
      expiresAt: lease?.expires_at ?? null,
      // The lease token is intentionally never selected or returned.
    },
    approvals: {
      count: approvals.length,
      pendingCount: pendingApprovalCount,
      consumedCount: approvals.filter(item => Boolean(item.consumed_at)).length,
      revokedCount: approvals.filter(item => Boolean(item.revoked_at)).length,
      records: approvals.map(item => ({
        approvalId: item.approval_id,
        resolution: item.resolution,
        expiresAt: item.expires_at,
        consumedAt: item.consumed_at ?? null,
        revokedAt: item.revoked_at ?? null
      }))
    },
    budgetReservations,
    commits: {
      count: commits.length,
      outcomes: commits.map(item => ({
        effectId: item.effect_id,
        resolution: item.resolution,
        leaseGeneration: item.lease_generation,
        committedAt: item.committed_at
      }))
    },
    sections: {
      task: { source: "agent_tasks", observedAt, records: 1 },
      effects: { source: "agent_task_effects + agent_task_effect_events", observedAt, records: effects.length },
      reconciliationLease: { source: "agent_task_reconciliation_leases", observedAt, records: lease ? 1 : 0 },
      approvals: { source: "owner_reconciliation_approvals", observedAt, records: approvals.length },
      budgetReservations: { source: "ai_budget_reservations", observedAt, status: budgetReservations.status, records: budgetReservations.count },
      commits: { source: "owner_reconciliation_resolution_commits", observedAt, records: commits.length }
    }
  };
}
