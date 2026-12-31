import { getAgent } from "./agent-registry.js";
import { validateVcsAgentRuntimeBindings } from "./agent-runtime-binding-contract.js";
import { evaluateVcsRoleDelegation } from "./agent-organizational-role-contracts.js";

/**
 * Resolves a stable VCS Agent ID to an eligible legacy runtime candidate.
 * This is admission evidence only; it never writes an assignment or dispatches work.
 */
export function evaluateVcsStableAgentAssignmentAdmission({
  identityRegistryReadback,
  bindingReadback,
  readinessReadback,
  taskId,
  targetAgentId,
  delegatorAgentId
} = {}) {
  const deny = reason => Object.freeze({ ok: false, reason });
  if (typeof taskId !== "string" || !taskId.trim() ||
      typeof targetAgentId !== "string" || !/^vcs-agent-[a-z0-9][a-z0-9-]{0,79}$/.test(targetAgentId) ||
      typeof delegatorAgentId !== "string" || !/^vcs-agent-[a-z0-9][a-z0-9-]{0,79}$/.test(delegatorAgentId)) {
    return deny("stable_agent_assignment_input_invalid");
  }
  if (!readinessReadback || !Array.isArray(readinessReadback.decisions) ||
      readinessReadback.safety?.readOnly !== true ||
      readinessReadback.safety?.automaticAssignment !== false ||
      readinessReadback.safety?.automaticExecution !== false) {
    return deny("verified_read_only_assignment_readiness_required");
  }
  const bindings = validateVcsAgentRuntimeBindings({ identityRegistryReadback, bindingReadback });
  if (!bindings.ok) return deny(bindings.reason);
  const identity = identityRegistryReadback.records.find(item => item.agentId === targetAgentId);
  if (!identity) return deny("stable_agent_identity_unknown");
  if (identity.status !== "active") return deny("stable_agent_identity_not_active");
  const delegatorIdentity = identityRegistryReadback.records.find(item => item.agentId === delegatorAgentId);
  if (!delegatorIdentity) return deny("stable_agent_delegator_identity_unknown");
  if (delegatorIdentity.status !== "active") return deny("stable_agent_delegator_identity_not_active");
  if (delegatorAgentId === targetAgentId) return deny("stable_agent_self_assignment_denied");
  const binding = bindings.bindings.find(item => item.agentId === targetAgentId);
  if (!binding) return deny("stable_agent_runtime_binding_missing");
  if (binding.status !== "active") return deny("stable_agent_runtime_binding_not_active");
  if (binding.roleId !== identity.roleId ||
      binding.identityRoleBindingVersion !== identity.roleBindingVersion) {
    return deny("stable_agent_role_binding_mismatch");
  }
  const runtimeAgent = getAgent(binding.runtimeAgentId);
  if (!runtimeAgent || !runtimeAgent.enabled) return deny("bound_runtime_agent_not_enabled");
  const decision = readinessReadback.decisions.find(item => item.taskId === taskId);
  if (!decision || decision.readiness !== "candidate_ready_for_assignment_review" ||
      !Array.isArray(decision.candidateAgentIds) ||
      !decision.candidateAgentIds.includes(binding.runtimeAgentId)) {
    return deny("bound_runtime_agent_not_a_task_candidate");
  }
  const delegation = evaluateVcsRoleDelegation({
    requesterRoleId: delegatorIdentity.roleId,
    targetRoleId: binding.roleId
  });
  if (!delegation.allowed) return deny("organizational_delegation_denied:" + delegation.reason);
  return Object.freeze({
    ok: true,
    taskId,
    stableAgentId: targetAgentId,
    delegatorAgentId,
    delegatorRoleId: delegatorIdentity.roleId,
    runtimeAgentId: binding.runtimeAgentId,
    roleId: binding.roleId,
    roleBindingVersion: binding.identityRoleBindingVersion,
    safety: Object.freeze({
      stableIdentityResolved: true,
      explicitBindingVerified: true,
      runtimeCandidateVerified: true,
      organizationalDelegationVerified: true,
      assignmentPersisted: false,
      taskDispatched: false,
      executionAuthorized: false
    })
  });
}
