/**
 * VCS Organizational Role Contracts
 *
 * Versioned organizational metadata and deterministic delegation checks.
 * These contracts do not provision identities, grant tools, or activate agents.
 */

export const VCS_ROLE_CONTRACT_VERSION = "1.1.0";

const OWNER_RESERVED_ACTIONS = new Set([
  "production_deploy",
  "production_activation",
  "secret_change",
  "destructive_data_change",
  "external_publish",
  "external_communication",
  "payment",
  "material_spend",
  "paid_provider_activation",
  "access_control_change",
  "ownership_change",
  "legal_commitment"
]);

const SPECIALIST_EXECUTION_ROLES = Object.freeze([
  "repository_engineering_agent",
  "infrastructure_operations_agent",
  "security_analysis_agent",
  "debugging_agent",
  "database_integrity_agent",
  "release_readiness_agent",
  "product_research_agent",
  "specialist_fixer_agent"
]);

const ROLES = Object.freeze([
  {
    id: "founder_owner",
    name: "Founder and Owner",
    roleKind: "human_owner",
    reportsTo: null,
    mayDelegateTo: Object.freeze(["central_intelligence"]),
    ownerApprovalRequiredFor: Object.freeze([])
  },
  {
    id: "central_intelligence",
    name: "Central Intelligence / Chief AI Orchestrator",
    roleKind: "target_runtime_role",
    reportsTo: "founder_owner",
    mayDelegateTo: Object.freeze([
      "senior_engineering_agent",
      "security_lead",
      "qa_independent_verification_lead",
      "infrastructure_reliability_lead",
      "data_database_lead",
      "product_experience_lead",
      "research_provider_evaluation_lead",
      "finance_business_operations_lead",
      "trust_safety_rights_marketplace_lead"
    ]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "project_technical_manager",
    name: "VCS Project Technical Manager",
    roleKind: "current_chatgpt_collaboration_role",
    reportsTo: "founder_owner",
    mayDelegateTo: Object.freeze([]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "senior_engineering_agent",
    name: "Senior Engineering Agent",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze([...SPECIALIST_EXECUTION_ROLES]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "security_lead",
    name: "Security and Policy Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze(["security_analysis_agent"]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "qa_independent_verification_lead",
    name: "QA and Independent Verification Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze(["qa_test_agent"]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "infrastructure_reliability_lead",
    name: "Infrastructure and Reliability Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze(["infrastructure_operations_agent"]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "data_database_lead",
    name: "Data and Database Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze(["database_integrity_agent"]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "product_experience_lead",
    name: "Product and Experience Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze(["product_research_agent"]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "research_provider_evaluation_lead",
    name: "Research and Provider Evaluation Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze(["product_research_agent"]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "finance_business_operations_lead",
    name: "Finance and Business Operations Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze([]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  {
    id: "trust_safety_rights_marketplace_lead",
    name: "Trust, Safety, Rights and Marketplace Lead",
    roleKind: "target_runtime_role",
    reportsTo: "central_intelligence",
    mayDelegateTo: Object.freeze([]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  },
  ...SPECIALIST_EXECUTION_ROLES.map(id => ({
    id,
    name: id.split("_").map(part => part[0].toUpperCase() + part.slice(1)).join(" "),
    roleKind: "target_runtime_role",
    reportsTo: "domain_lead",
    mayDelegateTo: Object.freeze([]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  })),
  {
    id: "qa_test_agent",
    name: "Independent QA Test Agent",
    roleKind: "target_runtime_role",
    reportsTo: "qa_independent_verification_lead",
    mayDelegateTo: Object.freeze([]),
    ownerApprovalRequiredFor: Object.freeze([...OWNER_RESERVED_ACTIONS])
  }
]);

const ROLE_MAP = new Map(ROLES.map(role => [role.id, role]));

function normalizeRoleId(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(field + " is required.");
  }
  return value.trim();
}

export function listVcsOrganizationalRoles() {
  return ROLES.map(role => ({
    ...role,
    mayDelegateTo: [...role.mayDelegateTo],
    ownerApprovalRequiredFor: [...role.ownerApprovalRequiredFor]
  }));
}

export function getVcsOrganizationalRole(roleId) {
  if (typeof roleId !== "string") return null;
  const role = ROLE_MAP.get(roleId);
  return role ? {
    ...role,
    mayDelegateTo: [...role.mayDelegateTo],
    ownerApprovalRequiredFor: [...role.ownerApprovalRequiredFor]
  } : null;
}

/**
 * Evaluates organizational delegation only. A successful result is not a
 * runtime credential, tool grant, task assignment, or execution authorization.
 */
export function evaluateVcsRoleDelegation({
  requesterRoleId,
  targetRoleId,
  action = null
} = {}) {
  const requester = normalizeRoleId(requesterRoleId, "requesterRoleId");
  const target = normalizeRoleId(targetRoleId, "targetRoleId");
  const sourceRole = ROLE_MAP.get(requester);
  const targetRole = ROLE_MAP.get(target);

  if (!sourceRole) {
    return { allowed: false, reason: "requester_role_unknown" };
  }
  if (!targetRole) {
    return { allowed: false, reason: "target_role_unknown" };
  }
  if (OWNER_RESERVED_ACTIONS.has(action)) {
    return {
      allowed: false,
      reason: "owner_approval_required",
      requiredApproverRoleId: "founder_owner"
    };
  }
  if (sourceRole.roleKind === "current_chatgpt_collaboration_role") {
    return { allowed: false, reason: "collaboration_role_is_not_runtime_delegator" };
  }
  if (!sourceRole.mayDelegateTo.includes(target)) {
    return { allowed: false, reason: "delegation_not_in_role_contract" };
  }
  return {
    allowed: true,
    requesterRoleId: requester,
    targetRoleId: target,
    action,
    runtimeProvisioning: false,
    toolGrant: false,
    executionAuthorized: false
  };
}

export function isVcsRuntimeRole(roleId) {
  const role = ROLE_MAP.get(roleId);
  return Boolean(role && role.roleKind === "target_runtime_role");
}

// Explicit mapping from existing runtime agent IDs to organizational roles.
// Unmapped agents cannot receive a role-bound orchestration assignment.
const AGENT_ROLE_BINDINGS = Object.freeze({
  technology_operator: "debugging_agent",
  quality_reviewer: "qa_test_agent"
});

export function getVcsAgentOrganizationalRole(agentId) {
  if (typeof agentId !== "string") return null;
  const roleId = AGENT_ROLE_BINDINGS[agentId];
  return roleId ? getVcsOrganizationalRole(roleId) : null;
}

export function getVcsAgentOrganizationalRoleId(agentId) {
  if (typeof agentId !== "string") return null;
  return AGENT_ROLE_BINDINGS[agentId] ?? null;
}
