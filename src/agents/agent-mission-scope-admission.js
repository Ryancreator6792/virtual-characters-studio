import { isVcsVerifiedAgentPrincipal } from "./agent-principal-assertion.js";
import { resolveVcsAgentIdentity } from "./agent-identity-registry-contract.js";

function deny(reason) {
  return Object.freeze({ admitted: false, reason });
}

function validText(value, maxLength = 128) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= maxLength && value.trim() === value &&
    !/[\\u0000-\\u001f\\u007f]/.test(value);
}

/**
 * Evaluates an authenticated agent against a verified identity snapshot and
 * an independently verified, bounded mission envelope.
 *
 * This is an admission decision only. It does not assign a task, delegate to
 * another agent, claim work, invoke a tool, or authorize execution.
 */
export function evaluateVcsAgentMissionScopeAdmission({
  registryReadback,
  verifiedPrincipal,
  missionReadback,
  requiredScope,
  now = Date.now()
} = {}) {
  if (!isVcsVerifiedAgentPrincipal(verifiedPrincipal)) {
    return deny("verified_agent_principal_required");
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
    return deny("mission_admission_time_invalid");
  }
  if (!validText(requiredScope, 128)) {
    return deny("mission_scope_required");
  }

  const identity = resolveVcsAgentIdentity({
    records: registryReadback.records,
    verifiedPrincipal
  });
  if (!identity.ok) return deny(identity.reason);

  const mission = missionReadback.mission;
  if (!validText(mission.missionId, 128) ||
      mission.status !== "active" ||
      !Number.isSafeInteger(mission.expiresAt) ||
      mission.expiresAt <= now ||
      !Array.isArray(mission.authorizedAgentIds) ||
      !Array.isArray(mission.allowedScopes)) {
    return deny("mission_envelope_invalid_or_expired");
  }
  if (!mission.authorizedAgentIds.includes(identity.identity.agentId)) {
    return deny("agent_not_authorized_for_mission");
  }
  if (!mission.allowedScopes.includes(requiredScope) ||
      !identity.identity.scopes.includes(requiredScope)) {
    return deny("mission_scope_not_granted");
  }

  return Object.freeze({
    admitted: true,
    missionId: mission.missionId,
    agentId: identity.identity.agentId,
    roleId: identity.identity.roleId,
    roleBindingVersion: identity.identity.roleBindingVersion,
    requiredScope,
    safety: Object.freeze({
      identityVerified: true,
      missionScopeVerified: true,
      taskAssigned: false,
      delegated: false,
      taskClaimed: false,
      toolInvoked: false,
      executionAuthorized: false
    })
  });
}
