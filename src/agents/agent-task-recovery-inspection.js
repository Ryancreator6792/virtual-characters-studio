import { verifyAgentTaskRecoveryEvidence } from "./agent-task-recovery-evidence-integrity.js";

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
    SELECT id, agent_role, status, recovery_state, attempts, next_attempt_at,
           lease_generation, lease_expires_at, recovery_transition_id, created_at, updated_at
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
        commits: { source: "owner_reconciliation_resolution_commits", observedAt, records: 0 } }
    };
  }

  const [evidence, effectsResult, lease, approvalsResult, commitsResult] = await Promise.all([
    verifyAgentTaskRecoveryEvidence({ db, taskId: id }),
    db.prepare(`
      SELECT id, state, operation_type, attempt_generation, last_lease_generation,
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
    `).bind(id).all()
  ]);

  const effects = rows(effectsResult);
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
      status: task.status,
      recoveryState: task.recovery_state,
      leaseGeneration: task.lease_generation,
      recoveryTransitionId: task.recovery_transition_id,
      attempts: task.attempts,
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
      commits: { source: "owner_reconciliation_resolution_commits", observedAt, records: commits.length }
    }
  };
}
