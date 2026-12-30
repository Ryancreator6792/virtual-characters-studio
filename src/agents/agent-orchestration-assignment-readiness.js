import { listAgents } from "./agent-registry.js";
import { evaluateVcsRoleDelegation, getVcsAgentOrganizationalRoleId } from "./agent-organizational-role-contracts.js";

const MAX_TASKS = 50;
const STATUSES = new Set([
  "planned", "running", "blocked", "owner_approval_required",
  "completed", "failed", "cancelled"
]);

function fail(message) {
  throw new Error("Orchestration assignment readiness: " + message);
}

/**
 * Produces a read-only, dependency-aware agent candidate assessment.
 * When supplied, the progress projection is authoritative for current task
 * states; the immutable plan snapshot remains authoritative for task contracts.
 */
export function evaluateAgentOrchestrationAssignmentReadiness({
  planReadback,
  progressReadback = null
} = {}) {
  if (!planReadback || planReadback.integrity?.verified !== true ||
      planReadback.integrity?.readOnly !== true || !planReadback.plan) {
    fail("a verified read-only plan snapshot is required.");
  }

  const plan = planReadback.plan;
  if (typeof plan.id !== "string" || !plan.id ||
      !Array.isArray(plan.tasks) || plan.tasks.length < 1 ||
      plan.tasks.length > MAX_TASKS) {
    fail("the plan task graph is invalid.");
  }

  let currentStatuses = new Map();
  if (progressReadback !== null) {
    if (progressReadback.integrity?.verified !== true ||
        progressReadback.integrity?.readOnly !== true ||
        progressReadback.planId !== plan.id ||
        !Array.isArray(progressReadback.tasks) ||
        !Number.isSafeInteger(progressReadback.eventVersion) ||
        progressReadback.eventVersion < 0 ||
        progressReadback.tasks.length !== plan.tasks.length) {
      fail("the current progress projection is invalid or mismatched.");
    }
    for (const task of progressReadback.tasks) {
      if (!task || typeof task.taskId !== "string" ||
          !STATUSES.has(task.status) || currentStatuses.has(task.taskId)) {
        fail("the current progress task state is invalid.");
      }
      currentStatuses.set(task.taskId, task.status);
    }
  }

  const tasks = new Map();
  for (const task of plan.tasks) {
    if (!task || typeof task.taskId !== "string" || !task.taskId ||
        tasks.has(task.taskId) || typeof task.capability !== "string" ||
        !task.capability.trim() || !Array.isArray(task.dependencies) ||
        !STATUSES.has(task.status)) {
      fail("the task snapshot is invalid.");
    }
    if (task.dependencies.some(id => typeof id !== "string" ||
        !id.trim() || id === task.taskId)) {
      fail("a task dependency is invalid.");
    }
    const currentStatus = progressReadback
      ? currentStatuses.get(task.taskId)
      : task.status;
    if (!currentStatus) fail("the progress projection omits a plan task.");
    tasks.set(task.taskId, { ...task, currentStatus });
  }
  if (progressReadback &&
      [...currentStatuses.keys()].some(id => !tasks.has(id))) {
    fail("the progress projection contains an unknown task.");
  }

  const enabledAgents = listAgents({ enabledOnly: true });
  const decisions = plan.tasks.map(snapshot => {
    const task = tasks.get(snapshot.taskId);
    const unknownDependencies = task.dependencies.filter(id => !tasks.has(id));
    if (unknownDependencies.length) {
      return {
        taskId: task.taskId,
        capability: task.capability,
        readiness: "blocked",
        reason: "unknown_dependency",
        unknownDependencies,
        candidateAgentIds: [],
        recommendedAgentId: null,
        assignmentPerformed: false
      };
    }

    const incompleteDependencies = task.dependencies.filter(id =>
      tasks.get(id).currentStatus !== "completed"
    );
    const contract = task.executionContract ?? null;
    const candidates = enabledAgents
      .filter(agent => agent.capabilities.includes(task.capability))
      .filter(agent => !contract || agent.allowedTools.includes(contract.requiredTool))
      .filter(agent => !contract || agent.permissions.includes(contract.requiredPermission))
      .filter(agent => !contract || agent.autonomy === contract.autonomyClass)
      .map(agent => ({
        agentId: agent.id,
        department: agent.department,
        autonomy: agent.autonomy,
        capabilityVerified: true,
        toolContractVerified: Boolean(contract),
        permissionContractVerified: Boolean(contract),
        autonomyContractVerified: Boolean(contract)
      }));

    const base = {
      taskId: task.taskId,
      capability: task.capability,
      status: task.currentStatus,
      dependencies: [...task.dependencies],
      candidateAgentIds: candidates.map(candidate => candidate.agentId),
      candidates,
      assignedAgentId: task.assignedAgentId ?? null,
      recommendedAgentId: null,
      assignmentPerformed: false
    };

    if (task.requiresOwnerApproval || task.currentStatus === "owner_approval_required") {
      return { ...base, readiness: "owner_approval_required", reason: "owner_approval_gate" };
    }
    if (task.currentStatus !== "planned") {
      return { ...base, readiness: "not_assignable", reason: "task_not_in_planned_state" };
    }
    if (incompleteDependencies.length) {
      return {
        ...base,
        readiness: "waiting_for_dependencies",
        reason: "dependencies_not_completed",
        incompleteDependencies
      };
    }
    if (!candidates.length) {
      return { ...base, readiness: "capability_unavailable", reason: "no_enabled_agent_matches_capability" };
    }
    if (!contract) {
      return {
        ...base,
        readiness: "awaiting_tool_contract",
        reason: "explicit_execution_contract_required"
      };
    }

    const selected = candidates.length === 1 ? candidates[0].agentId : null;
    if (task.assignedAgentId && !candidates.some(item => item.agentId === task.assignedAgentId)) {
      return { ...base, readiness: "blocked", reason: "assigned_agent_contract_mismatch" };
    }
    return {
      ...base,
      readiness: "candidate_ready_for_assignment_review",
      reason: candidates.length === 1 ? "single_candidate_passed_contract_checks" : "multiple_candidates_require_selection",
      recommendedAgentId: task.assignedAgentId ?? selected
    };
  });

  const summary = {
    totalTasks: decisions.length,
    candidateReadyTasks: decisions.filter(item => item.readiness === "candidate_ready_for_assignment_review").length,
    waitingForDependencies: decisions.filter(item => item.readiness === "waiting_for_dependencies").length,
    awaitingToolContract: decisions.filter(item => item.readiness === "awaiting_tool_contract").length,
    ownerApprovalRequired: decisions.filter(item => item.readiness === "owner_approval_required").length,
    blockedTasks: decisions.filter(item => ["blocked", "capability_unavailable"].includes(item.readiness)).length
  };

  return {
    planId: plan.id,
    summary,
    decisions,
    safety: {
      readOnly: true,
      automaticAssignment: false,
      automaticExecution: false,
      externalProviderCalls: false
    }
  };
}
