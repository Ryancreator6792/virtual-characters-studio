
import {
  getAgent,
  isAgentAllowedToUseTool,
  isAgentPermissionGranted
} from "./agent-registry.js";

import {
  getTaskAllocationRules
} from "./agent-task-allocation-policy.js";

function denied(reason, details = {}) {
  return {
    allowed: false,
    reason,
    ...details
  };
}

/**
 * Central runtime authorization guard.
 *
 * This module validates agent access before task execution.
 * It does not execute tasks, call AI providers, or modify data.
 *
 * Owner approval defaults to false.
 * Restricted tasks remain blocked until a trusted approval
 * mechanism supplies ownerApproved: true.
 */
export function authorizeAgentTaskExecution({
  taskType,
  agentId,
  ownerApproved = false
} = {}) {
  if (
    typeof taskType !== "string" ||
    !taskType.trim() ||
    typeof agentId !== "string" ||
    !agentId.trim()
  ) {
    return denied("invalid_authorization_request");
  }

  const normalizedTaskType = taskType.trim();
  const normalizedAgentId = agentId.trim();

  const rule = getTaskAllocationRules().find(
    item => item.taskType === normalizedTaskType
  );

  if (!rule) {
    return denied("unsupported_task_type");
  }

  if (normalizedAgentId !== rule.agentId) {
    return denied("agent_mismatch", {
      expectedAgentId: rule.agentId
    });
  }

  const agent = getAgent(normalizedAgentId);

  if (!agent || !agent.enabled) {
    return denied("agent_unavailable");
  }

  if (
    !agent.capabilities.includes(rule.capability)
  ) {
    return denied("capability_not_available", {
      requiredCapability: rule.capability
    });
  }

  if (
    !isAgentAllowedToUseTool(
      normalizedAgentId,
      rule.tool
    )
  ) {
    return denied("tool_not_allowed", {
      requiredTool: rule.tool
    });
  }

  if (
    !isAgentPermissionGranted(
      normalizedAgentId,
      rule.permission
    )
  ) {
    return denied("permission_not_granted", {
      requiredPermission: rule.permission
    });
  }

  if (
    rule.requiresOwnerApproval &&
    ownerApproved !== true
  ) {
    return denied("owner_approval_required", {
      requiresOwnerApproval: true,
      risk: rule.risk ?? "restricted_operation"
    });
  }

  return {
    allowed: true,
    reason: "agent_capability_tool_permission_and_approval_verified",
    agentId: normalizedAgentId,
    taskType: normalizedTaskType,
    requiredCapability: rule.capability,
    requiredTool: rule.tool,
    requiredPermission: rule.permission,
    requiresOwnerApproval: Boolean(
      rule.requiresOwnerApproval
    )
  };
}
