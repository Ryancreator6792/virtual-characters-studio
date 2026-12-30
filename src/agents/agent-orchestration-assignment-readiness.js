import { listAgents } from "./agent-registry.js";

const MAX_TASKS = 50;
const ACTIVE_STATUSES = new Set(["planned", "blocked", "owner_approval_required"]);

function fail(message) {
  throw new Error("Orchestration assignment readiness: " + message);
}

function candidateFor(task, agent) {
  if (!agent.capabilities.includes(task.capability)) return false;
  if (task.requiredTool && !agent.allowedTools.includes(task.requiredTool)) return false;
  if (task.requiredPermission && !agent.permissions.includes(task.requiredPermission)) return false;
  return true;
}

/**
 * Produces a read-only, dependency-aware agent candidate assessment.
 * It never assigns an agent, mutates a plan, dispatches a task, or executes work.
 */
export function evaluateAgentOrchestrationAssignmentReadiness({ planReadback } = {}) {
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

  const tasks = new Map();
  for (const task of plan.tasks) {
    if (!task || typeof task.taskId !== "string" || !task.taskId ||
        tasks.has(task.taskId) || typeof task.capability !== "string" ||
        !task.capability.trim() || !Array.isArray(task.dependencies) ||
        !ACTIVE_STATUSES.has(task.status)) {
      fail("the task snapshot is invalid.");
    }
    if (task.dependencies.some(id => typeof id !== "string" ||
        !id.trim() || id === task.taskId)) {
      fail("a task dependency is invalid.");
    }
    tasks.set(task.taskId, task);
  }

  const enabledAgents = listAgents({ enabledOnly: true });
  const decisions = plan.tasks.map(task => {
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
      tasks.get(id).status !== "completed"
    );
    const candidates = enabledAgents
      .filter(agent => agent.capabilities.includes(task.capability))
      .filter(agent => !task.requiredTool || agent.allowedTools.includes(task.requiredTool))
      .filter(agent => !task.requiredPermission || agent.permissions.includes(task.requiredPermission))
      .map(agent => ({
        agentId: agent.id,
        department: agent.department,
        autonomy: agent.autonomy,
        capabilityVerified: true,
        toolContractVerified: Boolean(task.requiredTool),
        permissionContractVerified: Boolean(task.requiredPermission)
      }));

    const base = {
      taskId: task.taskId,
      capability: task.capability,
      dependencies: [...task.dependencies],
      candidateAgentIds: candidates.map(candidate => candidate.agentId),
      candidates,
      assignedAgentId: task.assignedAgentId ?? null,
      recommendedAgentId: null,
      assignmentPerformed: false
    };

    if (task.requiresOwnerApproval || task.status === "owner_approval_required") {
      return { ...base, readiness: "owner_approval_required", reason: "owner_approval_gate" };
    }
    if (task.status !== "planned") {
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
    if (!task.requiredTool || !task.requiredPermission) {
      return {
        ...base,
        readiness: "awaiting_tool_contract",
        reason: "explicit_tool_and_permission_contract_required"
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
