
import {
  getAgent,
  isAgentAllowedToUseTool,
  isAgentPermissionGranted
} from "./agent-registry.js";

const TASK_ALLOCATION_RULES = Object.freeze({
  system_health_check: {
    agentId: "system_observer",
    capability: "system_health_monitoring",
    tool: "health_read",
    permission: "read_health"
  },
  agent_registry_snapshot: {
    agentId: "system_observer",
    capability: "agent_activity_review",
    tool: "agent_registry_read",
    permission: "read_agent_registry"
  },
  task_queue_summary: {
    agentId: "system_observer",
    capability: "task_queue_monitoring",
    tool: "task_read",
    permission: "read_task"
  },
  episode_outline_draft: {
    agentId: "scriptwriter",
    capability: "story_outlining",
    tool: "content_draft",
    permission: "create_draft"
  },
  episode_screenplay_template_draft: {
    agentId: "scriptwriter",
    capability: "script_writing",
    tool: "content_draft",
    permission: "create_draft"
  },
  episode_screenplay_generate: {
    agentId: "scriptwriter",
    capability: "script_writing",
    tool: "content_draft",
    permission: "create_draft",
    requiresOwnerApproval: true,
    risk: "potential_ai_cost"
  },
  episode_shot_plan_create: {
    agentId: "production_manager",
    capability: "task_planning",
    tool: "task_create",
    permission: "create_task"
  },
  episode_subtitles_create: {
    agentId: "localization_manager",
    capability: "subtitle_drafting",
    tool: "content_draft",
    permission: "create_draft"
  },
  episode_subtitle_translation_create: {
    agentId: "localization_manager",
    capability: "translation",
    tool: "content_draft",
    permission: "create_draft",
    requiresOwnerApproval: true,
    risk: "potential_ai_cost"
  },
  episode_visual_pack_create: {
    agentId: "visual_director",
    capability: "visual_design",
    tool: "content_draft",
    permission: "create_draft"
  },
  episode_visual_execution_plan_create: {
    agentId: "visual_director",
    capability: "shot_planning",
    tool: "content_draft",
    permission: "create_draft"
  }
});

function safeText(value, maxLength = 128) {
  return typeof value === "string"
    ? value.trim().slice(0, maxLength)
    : "";
}

function safeNumber(value, fallback = 0) {
  const number = Number(value);

  return Number.isSafeInteger(number) && number >= 0
    ? number
    : fallback;
}

function safePriority(value) {
  const number = Number(value);

  return Number.isInteger(number) &&
    number >= 1 &&
    number <= 10
      ? number
      : 5;
}

function normalizeTask(task) {
  if (!task || typeof task !== "object") {
    return null;
  }

  const taskId = safeNumber(
    task.taskId ?? task.id
  );

  const taskType = safeText(
    task.taskType,
    128
  );

  if (!taskId) {
    return null;
  }

  return {
    taskId,
    taskType,
    priority: safePriority(task.priority),
    attempts: safeNumber(task.attempts),
    createdAt: safeText(task.createdAt, 64),
    assignedAgentId: safeText(
      task.agentId ?? task.assignedAgentId
    )
  };
}

function evaluateTask(task) {
  if (!task.taskType) {
    return {
      ...task,
      recommendedAgentId: null,
      requiredCapability: null,
      requiredTool: null,
      requiredPermission: null,
      decision: "unsupported",
      eligible: false,
      requiresOwnerApproval: false,
      reason: "missing_task_type"
    };
  }

  const rule = TASK_ALLOCATION_RULES[task.taskType];

  if (!rule) {
    return {
      ...task,
      recommendedAgentId: null,
      requiredCapability: null,
      requiredTool: null,
      requiredPermission: null,
      decision: "unsupported",
      eligible: false,
      requiresOwnerApproval: false,
      reason: "unsupported_task_type"
    };
  }

  const agent = getAgent(rule.agentId);

  if (!agent || !agent.enabled) {
    return {
      ...task,
      recommendedAgentId: rule.agentId,
      requiredCapability: rule.capability,
      requiredTool: rule.tool,
      requiredPermission: rule.permission,
      decision: "blocked",
      eligible: false,
      requiresOwnerApproval: Boolean(
        rule.requiresOwnerApproval
      ),
      reason: "agent_unavailable"
    };
  }

  if (!agent.capabilities.includes(rule.capability)) {
    return {
      ...task,
      recommendedAgentId: rule.agentId,
      requiredCapability: rule.capability,
      requiredTool: rule.tool,
      requiredPermission: rule.permission,
      decision: "blocked",
      eligible: false,
      requiresOwnerApproval: Boolean(
        rule.requiresOwnerApproval
      ),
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
      ...task,
      recommendedAgentId: rule.agentId,
      requiredCapability: rule.capability,
      requiredTool: rule.tool,
      requiredPermission: rule.permission,
      decision: "blocked",
      eligible: false,
      requiresOwnerApproval: Boolean(
        rule.requiresOwnerApproval
      ),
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
      ...task,
      recommendedAgentId: rule.agentId,
      requiredCapability: rule.capability,
      requiredTool: rule.tool,
      requiredPermission: rule.permission,
      decision: "blocked",
      eligible: false,
      requiresOwnerApproval: Boolean(
        rule.requiresOwnerApproval
      ),
      reason: "permission_not_granted"
    };
  }

  if (rule.requiresOwnerApproval) {
    return {
      ...task,
      recommendedAgentId: rule.agentId,
      requiredCapability: rule.capability,
      requiredTool: rule.tool,
      requiredPermission: rule.permission,
      decision: "approval_required",
      eligible: false,
      requiresOwnerApproval: true,
      risk: rule.risk ?? "restricted_operation",
      reason: "owner_approval_and_budget_gate_required"
    };
  }

  if (
    task.assignedAgentId &&
    task.assignedAgentId !== rule.agentId
  ) {
    return {
      ...task,
      recommendedAgentId: rule.agentId,
      requiredCapability: rule.capability,
      requiredTool: rule.tool,
      requiredPermission: rule.permission,
      decision: "reassignment_required",
      eligible: false,
      requiresOwnerApproval: false,
      reason: "assigned_agent_mismatch"
    };
  }

  return {
    ...task,
    recommendedAgentId: rule.agentId,
    requiredCapability: rule.capability,
    requiredTool: rule.tool,
    requiredPermission: rule.permission,
    decision: task.assignedAgentId
      ? "ready"
      : "assignment_recommended",
    eligible: true,
    requiresOwnerApproval: false,
    reason: task.assignedAgentId
      ? "agent_capability_tool_and_permission_verified"
      : "eligible_agent_capability_tool_and_permission_identified"
  };
}

function compareTasks(a, b) {
  if (a.priority !== b.priority) {
    return b.priority - a.priority;
  }

  const dateA = Date.parse(a.createdAt) || 0;
  const dateB = Date.parse(b.createdAt) || 0;

  if (dateA !== dateB) {
    return dateA - dateB;
  }

  return a.taskId - b.taskId;
}

export function planAgentTaskAllocations({
  tasks
} = {}) {
  if (!Array.isArray(tasks)) {
    throw new Error("Tasks must be an array.");
  }

  if (tasks.length > 50) {
    throw new Error("Allocation planning limit exceeded.");
  }

  const normalizedTasks = tasks
    .map(normalizeTask)
    .filter(Boolean)
    .sort(compareTasks);

  const decisions = normalizedTasks.map(evaluateTask);

  const readyTasks = decisions.filter(
    item => item.eligible
  ).length;

  const approvalRequiredTasks = decisions.filter(
    item => item.decision === "approval_required"
  ).length;

  const blockedTasks = decisions.filter(
    item =>
      !item.eligible &&
      item.decision !== "approval_required"
  ).length;

  return {
    generatedAt: new Date().toISOString(),

    policy: {
      type: "deterministic_role_based",
      automaticAssignment: false,
      automaticExecution: false,
      automaticPriorityChanges: false,
      paidAiEnabled: false,
      ownerApprovalRequiredForRestrictedTasks: true
    },

    summary: {
      totalTasks: decisions.length,
      readyTasks,
      blockedTasks,
      approvalRequiredTasks
    },

    decisions
  };
}

export function getTaskAllocationRules() {
  return Object.entries(TASK_ALLOCATION_RULES).map(
    ([taskType, rule]) => ({
      taskType,
      agentId: rule.agentId,
      capability: rule.capability,
      tool: rule.tool,
      permission: rule.permission,
      requiresOwnerApproval: Boolean(
        rule.requiresOwnerApproval
      ),
      risk: rule.risk ?? "standard"
    })
  );
}
