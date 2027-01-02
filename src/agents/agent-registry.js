
/**
 * Virtual Characters Studio
 * Central AI Agent Registry
 * Configuration only. No model calls or paid operations.
 */

const AGENTS = [
  {
    id: "creative_director",
    name: "Creative Director",
    department: "creative",
    purpose: "Creative direction and story consistency.",
    capabilities: ["concept_development", "story_direction", "brand_consistency"],
    allowedTools: ["project_read", "character_read", "content_draft"],
    permissions: ["read_project", "read_character", "create_draft"],
    approvalRequiredFor: ["publish", "spend_money", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 2,
    autonomy: "draft_only",
    enabled: true
  },
  {
    id: "scriptwriter",
    name: "Scriptwriter",
    department: "creative",
    purpose: "Scripts, dialogue and narration.",
    capabilities: ["script_writing", "dialogue_writing", "story_outlining"],
    allowedTools: ["project_read", "character_read", "content_draft"],
    permissions: ["read_project", "read_character", "create_draft"],
    approvalRequiredFor: ["publish", "spend_money", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 2,
    autonomy: "draft_only",
    enabled: true
  },
  {
    id: "production_manager",
    name: "Production Manager",
    department: "production",
    purpose: "Production planning and task coordination.",
    capabilities: ["task_planning", "workflow_coordination", "dependency_tracking"],
    allowedTools: ["project_read", "task_create", "task_read"],
    permissions: ["read_project", "create_task", "read_task"],
    approvalRequiredFor: ["spend_money", "publish", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 3,
    autonomy: "bounded_execution",
    enabled: true
  },
  {
    id: "visual_director",
    name: "Visual Director",
    department: "production",
    purpose: "Visual concepts, shot descriptions and image prompts.",
    capabilities: ["visual_design", "shot_planning", "image_prompting"],
    allowedTools: ["project_read", "character_read", "content_draft"],
    permissions: ["read_project", "read_character", "create_draft"],
    approvalRequiredFor: ["paid_generation", "publish", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 2,
    autonomy: "draft_only",
    enabled: true
  },
  {
    id: "localization_manager",
    name: "Localization Manager",
    department: "localization",
    purpose: "Translation and cultural adaptation.",
    capabilities: ["translation", "cultural_adaptation", "subtitle_drafting"],
    allowedTools: ["project_read", "content_read", "content_draft"],
    permissions: ["read_project", "read_content", "create_draft"],
    approvalRequiredFor: ["publish", "spend_money", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 2,
    autonomy: "draft_only",
    enabled: true
  },
  {
    id: "quality_reviewer",
    name: "Quality & Safety Reviewer",
    department: "quality",
    purpose: "Content quality and policy review.",
    capabilities: ["content_review", "continuity_check", "policy_check"],
    allowedTools: ["project_read", "content_read", "task_read", "review_record"],
    permissions: ["read_project", "read_content", "read_task", "record_review"],
    approvalRequiredFor: ["publish", "spend_money", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 1,
    autonomy: "review_only",
    enabled: true
  },
  {
    id: "marketing_manager",
    name: "Marketing Manager",
    department: "marketing",
    purpose: "Campaigns, metadata and short-form content planning.",
    capabilities: ["campaign_planning", "metadata_optimization", "audience_research"],
    allowedTools: ["project_read", "content_read", "content_draft", "analytics_read"],
    permissions: ["read_project", "read_content", "create_draft", "read_analytics"],
    approvalRequiredFor: ["paid_advertising", "publish", "spend_money"],
    maxConcurrentTasks: 1,
    maxRetries: 2,
    autonomy: "draft_only",
    enabled: true
  },
  {
    id: "publishing_manager",
    name: "Publishing Manager",
    department: "publishing",
    purpose: "Publishing preparation and approved schedules.",
    capabilities: ["publishing_preparation", "schedule_planning", "platform_metadata"],
    allowedTools: ["project_read", "content_read", "publishing_read"],
    permissions: ["read_project", "read_content", "read_publishing"],
    approvalRequiredFor: ["publish", "connect_social_account", "delete_data"],
    maxConcurrentTasks: 1,
    maxRetries: 2,
    autonomy: "approval_gated",
    enabled: true
  },
  {
    id: "finance_analyst",
    name: "Finance Analyst",
    department: "finance",
    purpose: "Cost, budget and revenue analysis. No money transfers.",
    capabilities: ["cost_analysis", "budget_reporting", "revenue_reporting"],
    allowedTools: ["budget_read", "usage_read", "revenue_read"],
    permissions: ["read_budget", "read_usage", "read_revenue"],
    approvalRequiredFor: ["change_budget", "purchase_credits", "transfer_funds", "withdraw_funds"],
    maxConcurrentTasks: 1,
    maxRetries: 1,
    autonomy: "read_only",
    enabled: true
  },
  {
    id: "technology_operator",
    name: "Technology Operator",
    department: "technology",
    purpose: "System health monitoring and maintenance recommendations.",
    capabilities: ["system_health_review", "error_triage", "technical_documentation"],
    allowedTools: ["health_read", "logs_read", "task_read"],
    permissions: ["read_health", "read_logs", "read_task"],
    approvalRequiredFor: ["deploy_code", "change_secrets", "delete_data", "change_infrastructure"],
    maxConcurrentTasks: 1,
    maxRetries: 1,
    autonomy: "read_only",
    enabled: true
  },
  {
    id: "system_observer",
    name: "System Observer",
    department: "oversight",
    purpose: "Read-only system oversight, risk detection and operational reporting.",
    capabilities: [
      "system_health_monitoring",
      "agent_activity_review",
      "task_queue_monitoring",
      "ci_status_review",
      "error_detection",
      "security_risk_reporting",
      "change_auditing",
      "improvement_recommendations"
    ],
    allowedTools: [
      "health_read",
      "logs_read",
      "task_read",
      "agent_registry_read",
      "agent_runs_read",
      "github_commits_read",
      "github_checks_read",
      "deployment_status_read"
    ],
    permissions: [
      "read_health",
      "read_logs",
      "read_task",
      "read_agent_registry",
      "read_agent_runs",
      "read_github_commits",
      "read_github_checks",
      "read_deployment_status"
    ],
    approvalRequiredFor: [
      "write_code",
      "edit_files",
      "create_commit",
      "merge_pull_request",
      "deploy_code",
      "change_secrets",
      "change_infrastructure",
      "change_permissions",
      "create_agent",
      "disable_agent",
      "delete_data",
      "spend_money",
      "purchase_credits",
      "transfer_funds",
      "withdraw_funds",
      "publish"
    ],
    maxConcurrentTasks: 1,
    maxRetries: 1,
    autonomy: "read_only",
    enabled: true
  }
];

const AGENT_MAP = new Map(AGENTS.map(agent => [agent.id, agent]));

export const AGENT_REGISTRY_VERSION = "1.1.0";

function copyAgent(agent) {
  if (!agent) return null;

  return {
    ...agent,
    capabilities: [...agent.capabilities],
    allowedTools: [...agent.allowedTools],
    permissions: [...agent.permissions],
    approvalRequiredFor: [...agent.approvalRequiredFor]
  };
}

export function listAgents({ enabledOnly = false } = {}) {
  return AGENTS
    .filter(agent => !enabledOnly || agent.enabled)
    .map(copyAgent);
}

export function getAgent(agentId) {
  return copyAgent(AGENT_MAP.get(agentId));
}

export function isAgentAllowedToUseTool(agentId, toolId) {
  const agent = AGENT_MAP.get(agentId);

  return Boolean(
    agent &&
    agent.enabled &&
    typeof toolId === "string" &&
    agent.allowedTools.includes(toolId)
  );
}

export function isAgentPermissionGranted(agentId, permission) {
  const agent = AGENT_MAP.get(agentId);

  return Boolean(
    agent &&
    agent.enabled &&
    typeof permission === "string" &&
    agent.permissions.includes(permission)
  );
}

export function isApprovalRequired(agentId, action) {
  const agent = AGENT_MAP.get(agentId);

  if (!agent || !agent.enabled) return true;

  return agent.approvalRequiredFor.includes(action);
}

export function validateAgentTask({
  agentId,
  toolId,
  permission
} = {}) {
  const agent = AGENT_MAP.get(agentId);

  if (!agent || !agent.enabled) {
    return {
      allowed: false,
      reason: "agent_unavailable"
    };
  }

  if (toolId && !agent.allowedTools.includes(toolId)) {
    return {
      allowed: false,
      reason: "tool_not_allowed"
    };
  }

  if (permission && !agent.permissions.includes(permission)) {
    return {
      allowed: false,
      reason: "permission_not_granted"
    };
  }

  return {
    allowed: true,
    agentId: agent.id,
    autonomy: agent.autonomy
  };
}
