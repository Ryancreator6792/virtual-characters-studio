import {
  evaluateVcsRoleDelegation,
  getVcsOrganizationalRole,
  isVcsRuntimeRole
} from "./agent-organizational-role-contracts.js";
import { isVcsVerifiedAgentPrincipal } from "./agent-principal-assertion.js";

const ROUTE_TYPES = new Set([
  "qa_finding_to_senior",
  "senior_to_specialist_fixer",
  "specialist_fixer_result_to_senior",
  "senior_to_qa_reverification",
  "senior_final_result_to_central"
]);

const FIXER_ROLE_IDS = new Set([
  "specialist_fixer_agent",
  "repository_engineering_agent",
  "infrastructure_operations_agent",
  "security_analysis_agent",
  "debugging_agent",
  "database_integrity_agent"
]);

function validId(value) {
  return typeof value === "string" && value.trim().length > 0 &&
    value.length <= 128 && value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function denied(reason) {
  return Object.freeze({ allowed: false, reason });
}

/**
 * Validates a single hand-off in a multi-agent mission graph.
 *
 * This is a routing contract only. It does not persist a task, authenticate
 * the caller, dispatch work, grant tools, or authorize execution. Callers
 * must supply a principal produced by verifyVcsAgentPrincipalAssertion and
 * must separately enforce the durable assignment and execution gates.
 */
export function evaluateVcsMissionRoute({
  routeType,
  missionId,
  taskId,
  parentTaskId = null,
  sourcePrincipal,
  targetAgentId,
  targetRoleId,
  findingId = null,
  reviewedAgentId = null
} = {}) {
  if (!ROUTE_TYPES.has(routeType)) return denied("mission_route_type_unknown");
  if (!validId(missionId) || !validId(taskId) ||
      !validId(targetAgentId) || !validId(targetRoleId)) {
    return denied("mission_route_identity_invalid");
  }
  if (!isVcsVerifiedAgentPrincipal(sourcePrincipal) ||
      sourcePrincipal.authenticated !== true ||
      sourcePrincipal.type !== "agent" || !validId(sourcePrincipal.id) ||
      !validId(sourcePrincipal.roleId) ||
      !isVcsRuntimeRole(sourcePrincipal.roleId)) {
    return denied("verified_agent_principal_required");
  }
  if (sourcePrincipal.id === targetAgentId) {
    return denied("self_routing_not_allowed");
  }
  if (!getVcsOrganizationalRole(targetRoleId)) {
    return denied("mission_route_target_role_unknown");
  }

  const sourceRoleId = sourcePrincipal.roleId;
  let expectedSourceRole;
  let expectedTargetRole;
  let requiresParent = false;
  let requiresFinding = false;
  let requiresIndependentReviewer = false;

  switch (routeType) {
    case "qa_finding_to_senior":
      expectedSourceRole = "qa_test_agent";
      expectedTargetRole = "senior_engineering_agent";
      requiresFinding = true;
      break;
    case "senior_to_specialist_fixer":
      expectedSourceRole = "senior_engineering_agent";
      if (!FIXER_ROLE_IDS.has(targetRoleId)) {
        return denied("target_is_not_an_approved_fixer_role");
      }
      requiresParent = true;
      requiresFinding = true;
      break;
    case "specialist_fixer_result_to_senior":
      if (!FIXER_ROLE_IDS.has(sourceRoleId)) {
        return denied("source_is_not_an_approved_fixer_role");
      }
      expectedTargetRole = "senior_engineering_agent";
      requiresParent = true;
      break;
    case "senior_to_qa_reverification":
      expectedSourceRole = "senior_engineering_agent";
      expectedTargetRole = "qa_test_agent";
      requiresParent = true;
      requiresIndependentReviewer = true;
      break;
    case "senior_final_result_to_central":
      expectedSourceRole = "senior_engineering_agent";
      expectedTargetRole = "central_intelligence";
      requiresParent = true;
      break;
    default:
      return denied("mission_route_type_unknown");
  }

  if (expectedSourceRole && sourceRoleId !== expectedSourceRole) {
    return denied("mission_route_source_role_mismatch");
  }
  if (expectedTargetRole && targetRoleId !== expectedTargetRole) {
    return denied("mission_route_target_role_mismatch");
  }
  if (requiresParent && (!validId(parentTaskId) || parentTaskId === taskId)) {
    return denied("mission_route_parent_task_required");
  }
  if (requiresFinding && !validId(findingId)) {
    return denied("mission_route_qa_finding_required");
  }
  if (requiresIndependentReviewer &&
      (!validId(reviewedAgentId) || reviewedAgentId === targetAgentId)) {
    return denied("independent_qa_reviewer_required");
  }

  // Senior Engineering may request an independent QA re-verification without
  // becoming QA's manager or gaining authority over the independent QA role.
  // This route is a bounded verification hand-back, not role delegation.
  if (routeType !== "qa_finding_to_senior" &&
      routeType !== "specialist_fixer_result_to_senior" &&
      routeType !== "senior_to_qa_reverification" &&
      routeType !== "senior_final_result_to_central") {
    const delegation = evaluateVcsRoleDelegation({
      requesterRoleId: sourceRoleId,
      targetRoleId
    });
    if (!delegation.allowed) {
      return denied("mission_route_delegation_denied:" + delegation.reason);
    }
  }

  return Object.freeze({
    allowed: true,
    route: Object.freeze({
      routeType,
      missionId,
      taskId,
      parentTaskId,
      sourceAgentId: sourcePrincipal.id,
      sourceRoleId,
      targetAgentId,
      targetRoleId,
      findingId,
      reviewedAgentId
    }),
    safety: Object.freeze({
      persisted: false,
      dispatched: false,
      executed: false,
      toolGrant: false,
      executionAuthorized: false
    })
  });
}
