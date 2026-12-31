import { evaluateVcsRoleDelegation } from "./agent-organizational-role-contracts.js";
import { resolveVcsAgentIdentity, validateVcsAgentIdentityRegistry } from "./agent-identity-registry-contract.js";
import { isVcsVerifiedAgentPrincipal } from "./agent-principal-assertion.js";

function deny(reason) {
  return Object.freeze({ admitted: false, reason });
}

function validText(value, maxLength = 128) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= maxLength && value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

/**
 * Evaluates a bounded delegation from an authenticated senior agent to an
 * active registered target. This is a read-only admission decision; it does
 * not create a handoff, assign a task, issue credentials, or execute work.
 */
export function evaluateVcsAgentDelegationAdmission({
  registryReadback,
  verifiedDelegatorPrincipal,
  missionReadback,
  targetAgentId,
  delegatorScope = "mission:delegate",
  targetScope = "mission:accept_delegation",
  now = Date.now()
} = {}) {
  if (!isVcsVerifiedAgentPrincipal(verifiedDelegatorPrincipal)) {
    return deny("verified_delegator_principal_required");
  }
  if (!registryReadback || registryReadback.integrity?.verified !== true ||
      registryReadback.integrity?.readOnly !== true ||
      !Array.isArray(registryReadback.records)) {
    return deny("verified_read_only_identity_registry_required");
  }
  if (!missionReadback || missionReadback.integrity?.verified !== true ||
      missionReadback.integrity?.readOnly !== true ||
      !missionReadback.mission || typeof missionReadback.mission !== "object") {
    return deny("verified_read_only_mission_envelope_required");
  }
  if (!Number.isSafeInteger(now) || now < 0) {
    return deny("delegation_admission_time_invalid");
  }
  if (!validText(targetAgentId, 96) ||
      !validText(delegatorScope) || !validText(targetScope)) {
    return deny("delegation_target_and_scopes_required");
  }

  const registry = validateVcsAgentIdentityRegistry({ records: registryReadback.records });
  if (!registry.ok) return deny(registry.reason);

  // Resolve against the original snapshot: the registry validator's
  // normalized projection includes retiredAt: null, while its input contract
  // permits retiredAt only for retired identities.
  const delegator = resolveVcsAgentIdentity({
    records: registryReadback.records,
    verifiedPrincipal: verifiedDelegatorPrincipal
  });
  if (!delegator.ok) return deny(delegator.reason);

  const mission = missionReadback.mission;
  if (!validText(mission.missionId) || mission.status !== "active" ||
      !Number.isSafeInteger(mission.expiresAt) || mission.expiresAt <= now ||
      !Array.isArray(mission.authorizedAgentIds) ||
      !Array.isArray(mission.allowedScopes)) {
    return deny("mission_envelope_invalid_or_expired");
  }
  if (!mission.authorizedAgentIds.includes(delegator.identity.agentId)) {
    return deny("delegator_not_authorized_for_mission");
  }
  if (!delegator.identity.scopes.includes(delegatorScope) ||
      !mission.allowedScopes.includes(delegatorScope)) {
    return deny("delegator_scope_not_granted");
  }

  if (targetAgentId === delegator.identity.agentId) {
    return deny("self_delegation_prohibited");
  }
  if (!mission.authorizedAgentIds.includes(targetAgentId)) {
    return deny("target_not_authorized_for_mission");
  }

  const target = registry.records.find(record => record.agentId === targetAgentId);
  if (!target) return deny("delegation_target_identity_unknown");
  if (target.status !== "active") return deny("delegation_target_identity_not_active");
  if (!target.scopes.includes(targetScope) || !mission.allowedScopes.includes(targetScope)) {
    return deny("delegation_target_scope_not_granted");
  }

  const roleDecision = evaluateVcsRoleDelegation({
    requesterRoleId: delegator.identity.roleId,
    targetRoleId: target.roleId
  });
  if (!roleDecision.allowed) {
    return deny("organizational_role_delegation_denied:" + roleDecision.reason);
  }

  return Object.freeze({
    admitted: true,
    missionId: mission.missionId,
    delegatorAgentId: delegator.identity.agentId,
    delegatorRoleId: delegator.identity.roleId,
    targetAgentId: target.agentId,
    targetRoleId: target.roleId,
    delegatorRoleBindingVersion: delegator.identity.roleBindingVersion,
    targetRoleBindingVersion: target.roleBindingVersion,
    delegatorScope,
    targetScope,
    safety: Object.freeze({
      delegatorIdentityVerified: true,
      targetIdentityActive: true,
      roleDelegationVerified: true,
      missionBoundaryVerified: true,
      handoffCreated: false,
      taskAssigned: false,
      credentialIssued: false,
      taskDispatched: false,
      executionAuthorized: false
    })
  });
}
