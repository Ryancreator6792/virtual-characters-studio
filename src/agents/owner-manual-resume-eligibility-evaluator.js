import { getAgent, AGENT_REGISTRY_VERSION } from "./agent-registry.js";
import { DURABLE_AGENT_TASK_ALLOWLIST } from "./agent-task-durable-allowlist.js";
import {
  DURABLE_TASK_RESUME_POLICIES,
  DURABLE_TASK_RESUME_POLICY_VERSION
} from "./agent-task-resume-policy-registry.js";

function deny(reason) {
  return Object.freeze({ policyEligible: false, reason, executionInvoked: false });
}
function validTimestamp(value) {
  return typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

/**
 * Pure, deny-by-default policy evaluation.
 *
 * A positive result is only a policy candidate. It is not authorization,
 * lease ownership, a task transition, a Queue dispatch, or execution authority.
 * All mutable predicates must be rechecked in the eventual atomic commit.
 */
export function evaluateOwnerManualResumeEligibility({ inspection, now = Date.now() } = {}) {
  if (!inspection || inspection.safeToResume !== false || inspection.executionInvoked !== false) {
    return deny("inspection_contract_invalid");
  }
  if (!Number.isSafeInteger(inspection.taskId) || inspection.taskId < 1 ||
      !inspection.task || !inspection.evidence || !inspection.approvals ||
      !inspection.commits || !inspection.reconciliationLease) {
    return deny("inspection_incomplete");
  }

  const observedAt = Date.parse(inspection.observedAt);
  const currentTime = now instanceof Date ? now.getTime() :
    typeof now === "number" ? now : Date.parse(now);
  if (!Number.isFinite(observedAt) || !Number.isFinite(currentTime) ||
      observedAt > currentTime || currentTime - observedAt > 60_000) {
    return deny("inspection_stale_or_timestamp_invalid");
  }

  const task = inspection.task;
  if (task.status !== "failed" || task.recoveryState !== "awaiting_reconciliation") {
    return deny("task_state_not_resume_candidate");
  }
  if (task.recoveryTransitionId !== null) return deny("recovery_transition_in_progress");
  if (!Number.isSafeInteger(task.attempts) || task.attempts < 1 ||
      !Number.isSafeInteger(task.leaseGeneration) || task.leaseGeneration < 1 ||
      typeof task.agentRole !== "string" || !task.agentRole ||
      typeof task.taskType !== "string" || !task.taskType ||
      !validTimestamp(task.updatedAt)) {
    return deny("task_snapshot_incomplete");
  }

  if (!task.lease || task.lease.hasToken !== false || task.lease.active !== false ||
      (task.lease.expiresAt !== null && !validTimestamp(task.lease.expiresAt)) ||
      (task.lease.expiresAt !== null && Date.parse(task.lease.expiresAt) > currentTime)) {
    return deny("execution_lease_present_or_active");
  }
  const reconciliationLease = inspection.reconciliationLease;
  if (reconciliationLease.active !== false ||
      typeof reconciliationLease.present !== "boolean" ||
      (reconciliationLease.actorId !== null &&
        (typeof reconciliationLease.actorId !== "string" || !reconciliationLease.actorId)) ||
      (reconciliationLease.expiresAt !== null && !validTimestamp(reconciliationLease.expiresAt)) ||
      (reconciliationLease.expiresAt !== null && Date.parse(reconciliationLease.expiresAt) > currentTime) ||
      (reconciliationLease.actorId !== null && reconciliationLease.expiresAt === null) ||
      (!reconciliationLease.present &&
        (reconciliationLease.actorId !== null || reconciliationLease.expiresAt !== null))) {
    return deny("reconciliation_lease_active_or_inconsistent");
  }

  const executionPolicy = inspection.executionPolicy;
  if (!executionPolicy || executionPolicy.registryVersion !== AGENT_REGISTRY_VERSION ||
      executionPolicy.resumePolicyVersion !== DURABLE_TASK_RESUME_POLICY_VERSION) {
    return deny("execution_policy_provenance_unavailable");
  }
  const agent = getAgent(task.agentRole);
  if (!agent || !agent.enabled || executionPolicy.agentEnabled !== true ||
      executionPolicy.agentMaxRetries !== agent.maxRetries ||
      executionPolicy.maxAttempts !== agent.maxRetries + 1) {
    return deny("agent_retry_policy_unavailable_or_changed");
  }
  if (task.attempts >= executionPolicy.maxAttempts) {
    return deny("retry_budget_exhausted");
  }

  const allowedAgent = DURABLE_AGENT_TASK_ALLOWLIST[task.taskType];
  const taskPolicy = DURABLE_TASK_RESUME_POLICIES[task.taskType];
  if (!allowedAgent || allowedAgent !== task.agentRole || !taskPolicy ||
      executionPolicy.durableExecutorAllowed !== true ||
      executionPolicy.restartSafeWithoutCheckpoint !== taskPolicy.restartSafeWithoutCheckpoint ||
      executionPolicy.checkpointResumeEnabled !== taskPolicy.checkpointResumeEnabled) {
    return deny("task_type_not_allowlisted_or_restart_safe");
  }

  const checkpoint = task.checkpoint;
  if (!checkpoint || checkpoint.valid !== true ||
      typeof checkpoint.present !== "boolean") return deny("checkpoint_metadata_invalid");
  if (checkpoint.present === true) {
    return deny(taskPolicy.checkpointResumeEnabled
      ? "checkpoint_contract_requires_separate_validation"
      : "checkpoint_resume_not_registered");
  }
  if (checkpoint.present !== false) return deny("checkpoint_metadata_inconsistent");
  if (checkpoint.stageKey !== null || checkpoint.stageVersion !== null ||
      checkpoint.digest !== null) {
    return deny("checkpoint_metadata_inconsistent");
  }
  if (taskPolicy.restartSafeWithoutCheckpoint !== true) {
    return deny("task_restart_from_beginning_not_allowlisted");
  }

  if (inspection.evidence.verified !== true ||
      !Array.isArray(inspection.evidence.issues) ||
      inspection.evidence.issues.length !== 0 ||
      !Array.isArray(inspection.evidence.effects) ||
      inspection.evidence.effects.length !== inspection.evidence.effectCount) {
    return deny("effect_evidence_incomplete_or_unverified");
  }
  if (!Number.isSafeInteger(inspection.evidence.effectCount) ||
      inspection.evidence.effectCount < 1) {
    return deny("effect_evidence_missing");
  }

  const effects = inspection.evidence.effects;
  const commits = inspection.commits.outcomes;
  if (!Array.isArray(commits) || inspection.commits.count !== commits.length) {
    return deny("resolution_receipts_incomplete");
  }

  const effectIds = new Set();
  for (const effect of effects) {
    if (!Number.isSafeInteger(effect.effectId) || effect.effectId < 1 ||
        effectIds.has(effect.effectId) ||
        typeof effect.operationType !== "string" || !effect.operationType.trim() ||
        !Number.isSafeInteger(effect.attemptGeneration) || effect.attemptGeneration < 1 ||
        !Number.isSafeInteger(effect.lastLeaseGeneration) ||
        effect.lastLeaseGeneration < effect.attemptGeneration ||
        !validTimestamp(effect.createdAt) || !validTimestamp(effect.updatedAt) ||
        !validTimestamp(effect.resolvedAt)) {
      return deny("effect_identity_or_generation_invalid");
    }
    effectIds.add(effect.effectId);

    const linked = commits.filter(receipt => receipt?.effectId === effect.effectId);
    if (effect.state === "not_applied") {
      if (linked.length !== 0) return deny("not_applied_effect_has_resolution_receipt");
    } else if (effect.state === "reconciled_not_applied") {
      if (linked.length !== 1 || linked[0].resolution !== "not_applied" ||
          !Number.isSafeInteger(linked[0].leaseGeneration) || linked[0].leaseGeneration < 1 ||
          !validTimestamp(linked[0].committedAt)) {
        return deny("effect_resolution_receipt_mismatch");
      }
    } else {
      return deny("effect_state_not_resume_eligible");
    }
  }
  if (commits.some(receipt => !effectIds.has(receipt?.effectId))) {
    return deny("orphaned_resolution_receipt");
  }

  if (!Array.isArray(inspection.approvals.records) ||
      !Number.isSafeInteger(inspection.approvals.pendingCount) ||
      inspection.approvals.pendingCount !== 0) {
    return deny("approval_unresolved");
  }
  if (inspection.approvals.records.some(item => !item?.consumedAt && !item?.revokedAt)) {
    return deny("approval_unresolved");
  }
  for (const item of inspection.approvals.records) {
    if (!item || typeof item.approvalId !== "string" || !item.approvalId ||
        !validTimestamp(item.expiresAt) ||
        (item.consumedAt !== null && !validTimestamp(item.consumedAt)) ||
        (item.revokedAt !== null && !validTimestamp(item.revokedAt)) ||
        (item.consumedAt && item.revokedAt)) {
      return deny("approval_state_inconsistent");
    }
    if (!item.consumedAt && !item.revokedAt) return deny("approval_unresolved");
  }

  return Object.freeze({
    policyEligible: true,
    reason: "all_read_only_eligibility_gates_passed",
    taskId: inspection.taskId,
    taskType: task.taskType,
    agentRole: task.agentRole,
    attempts: task.attempts,
    maxAttempts: executionPolicy.maxAttempts,
    effectCount: effects.length,
    executionInvoked: false,
    atomicCommitRequired: true
  });
}
