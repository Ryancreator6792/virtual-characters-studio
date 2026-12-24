
import {
  getAgent,
  isAgentAllowedToUseTool,
  isAgentPermissionGranted
} from "./agent-registry.js";

import {
  getTaskAllocationRules
} from "./agent-task-allocation-policy.js";

const MAX_DECISIONS = 50;

function safeText(value, maxLength = 128) {
  return typeof value === "string"
    ? value.trim().slice(0, maxLength)
    : "";
}

function normalizeDecision(item) {
  if (!item || typeof item !== "object") {
    return null;
  }

  const taskId = Number(item.taskId);
  const taskType = safeText(item.taskType);

  if (
    !Number.isSafeInteger(taskId) ||
    taskId < 1
  ) {
    return null;
  }

  return {
    taskId,
    taskType,
    decision: safeText(item.decision),
    eligible: item.eligible === true,
    recommendedAgentId: safeText(
      item.recommendedAgentId
    ),
    requiredCapability: safeText(
      item.requiredCapability
    ),
    requiredTool: safeText(
      item.requiredTool
    ),
    requiredPermission: safeText(
      item.requiredPermission
    ),
    assignedAgentId: safeText(
      item.assignedAgentId
    ),
    requiresOwnerApproval:
      item.requiresOwnerApproval === true
  };
}

function evaluateDecision(decision, rulesMap) {
  if (!decision.taskType) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "missing_task_type"
    };
  }

  const rule = rulesMap.get(decision.taskType);

  if (!rule) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "unsupported_task_type"
    };
  }

  if (
    decision.recommendedAgentId !== rule.agentId ||
    decision.requiredCapability !== rule.capability ||
    decision.requiredTool !== rule.tool ||
    decision.requiredPermission !== rule.permission
  ) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "allocation_policy_mismatch"
    };
  }

  const agent = getAgent(rule.agentId);

  if (!agent || !agent.enabled) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "agent_unavailable"
    };
  }

  if (!agent.capabilities.includes(rule.capability)) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "capability_not_available"
    };
  }

  if (
    !isAgentAllowedToUseTool(
      rule.agentId,
      rule.tool
    )
  ) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "tool_not_allowed"
    };
  }

  if (
    !isAgentPermissionGranted(
      rule.agentId,
      rule.permission
    )
  ) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "permission_not_granted"
    };
  }

  if (
    decision.assignedAgentId &&
    decision.assignedAgentId !== rule.agentId
  ) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: "assigned_agent_mismatch"
    };
  }

  if (
    rule.requiresOwnerApproval ||
    decision.requiresOwnerApproval
  ) {
    return {
      ...decision,
      readiness: "owner_approval_required",
      readyForAssignment: false,
      requiresOwnerApproval: true,
      risk: rule.risk ?? "restricted_operation",
      reason: "owner_approval_required"
    };
  }

  if (
    !decision.eligible ||
    !["ready", "assignment_recommended"].includes(
      decision.decision
    )
  ) {
    return {
      ...decision,
      readiness: "blocked",
      readyForAssignment: false,
      reason: safeText(decision.decision) ||
        "allocation_not_eligible"
    };
  }

  return {
    ...decision,
    readiness: "eligible_for_manual_assignment_review",
    readyForAssignment: true,
    requiresOwnerApproval: false,
    reason: "agent_capability_tool_and_permission_revalidated"
  };
}

export function evaluateAgentTaskAllocationReadiness({
  decisions
} = {}) {
  if (!Array.isArray(decisions)) {
    throw new Error("Allocation decisions must be an array.");
  }

  if (decisions.length > MAX_DECISIONS) {
    throw new Error("Readiness evaluation limit exceeded.");
  }

  const rulesMap = new Map(
    getTaskAllocationRules().map(rule => [
      rule.taskType,
      rule
    ])
  );

  const normalized = decisions.map(normalizeDecision);

  if (normalized.some(item => item === null)) {
    throw new Error("Invalid allocation decision record.");
  }

  const results = normalized.map(decision =>
    evaluateDecision(decision, rulesMap)
  );

  const readyTasks = results.filter(
    item => item.readyForAssignment
  ).length;

  const approvalRequiredTasks = results.filter(
    item => item.readiness === "owner_approval_required"
  ).length;

  const blockedTasks = results.filter(
    item => item.readiness === "blocked"
  ).length;

  return {
    generatedAt: new Date().toISOString(),

    summary: {
      totalTasks: results.length,
      readyTasks,
      approvalRequiredTasks,
      blockedTasks
    },

    decisions: results,

    safety: {
      readOnly: true,
      automaticAssignment: false,
      automaticExecution: false,
      automaticPriorityChanges: false,
      paidAiEnabled: false,
      externalAiCallsEnabled: false,
      ownerApprovalRequiredForRestrictedTasks: true
    }
  };
}
