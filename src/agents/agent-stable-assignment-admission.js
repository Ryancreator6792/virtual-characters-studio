import { getAgent } from "./agent-registry.js";
import { validateVcsAgentRuntimeBindings } from "./agent-runtime-binding-contract.js";
import { evaluateVcsRoleDelegation } from "./agent-organizational-role-contracts.js";
import { isVcsVerifiedAgentPrincipal } from "./agent-principal-assertion.js";
import { resolveVcsAgentIdentity } from "./agent-identity-registry-contract.js";

/**
 * Resolves a stable VCS Agent ID to an eligible legacy runtime candidate.
 * Delegator identity is derived only from a cryptographically verified principal.
 * This is admission evidence only; it never writes an assignment or dispatches work.
 */
export function evaluateVcsStableAgentAssignmentAdmission({
  identityRegistryReadback,
  bindingReadback,
  readinessReadback,
  taskId,
  targetAgentId,
  verifiedDelegatorPrincipal
} = {}) {
  const deny = reason => Object.freeze({ ok: false, reason });
  if (typeof taskId !== "string" || !taskId.trim() ||
      typeof targetAgentId !== "string" || !/^vcs-agent-[a-z0-9][a-z0-9-]{0,79}$/.test(targetAgentId)) {
    return deny("stable_agent_assignment_input_invalid");
  }
  if (!isVcsVerifiedAgentPrincipal(verifiedDelegatorPrincipal)) {
    return deny("verified_delegator_principal_required");
  }
  if (!identityRegistryReadback || identityRegistryReadback.integrity?.verified !== true ||
      identityRegistryReadback.integrity?.readOnly !== true ||
      !Array.isArray(identityRegistryReadback.records)) {
    return deny("verified_read_only_identity_registry_required");
  }
  if (!readinessReadback || !Array.isArray(readinessReadback.decisions) ||
      readinessReadback.safety?.readOnly !== true ||
      readinessReadback.safety?.automaticAssignment !== false ||
      readinessReadback.safety?.automaticExecution !== false) {
    return deny("verified_read_only_assignment_readiness_required");
  }
  const delegator = resolveVcsAgentIdentity({
    records: identityRegistryReadback.records,
    verifiedPrincipal: verifiedDelegatorPrincipal
  });
  if (!delegator.ok) return deny(delegator.reason);
  const bindings = validateVcsAgentRuntimeBindings({ identityRegistryReadback, bindingReadback });
  if (!bindings.ok) return deny(bindings.reason);
  const identity = identityRegistryReadback.records.find(item => item.agentId === targetAgentId);
  if (!identity) return deny("stable_agent_identity_unknown");
  if (identity.status !== "active") return deny("stable_agent_identity_not_active");
  if (delegator.identity.agentId === targetAgentId) return deny("stable_agent_self_assignment_denied");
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
    requesterRoleId: delegator.identity.roleId,
    targetRoleId: binding.roleId
  });
  if (!delegation.allowed) return deny("organizational_delegation_denied:" + delegation.reason);
  return Object.freeze({
    ok: true,
    taskId,
    stableAgentId: targetAgentId,
    delegatorAgentId: delegator.identity.agentId,
    delegatorRoleId: delegator.identity.roleId,
    runtimeAgentId: binding.runtimeAgentId,
    roleId: binding.roleId,
    roleBindingVersion: binding.identityRoleBindingVersion,
    safety: Object.freeze({
      delegatorCryptographicallyVerified: true,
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
