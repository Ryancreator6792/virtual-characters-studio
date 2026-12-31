import { evaluateVcsAgentDelegationAdmission } from "./agent-delegation-admission.js";
import { evaluateVcsStableAgentAssignmentAdmission } from "./agent-stable-assignment-admission.js";

function deny(reason) { return Object.freeze({ admitted: false, reason }); }
function validText(value, maxLength = 128) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= maxLength && value.trim() === value &&
    ![...value].some(character => { const code = character.charCodeAt(0); return code < 32 || code === 127; });
}

/**
 * Joins a persisted delegation handoff to stable-identity assignment admission.
 * Revalidates current delegation and assignment constraints and requires the
 * journal entry to identify the same mission, task, delegator, and target.
 * Admission only: no assignment persistence, dispatch, tool use, or execution.
 */
export function evaluateVcsDelegatedStableAssignmentAdmission({
  identityRegistryReadback, bindingReadback, readinessReadback,
  missionReadback, handoffReadback, handoffId, taskId, targetAgentId,
  verifiedDelegatorPrincipal, now = Date.now()
} = {}) {
  if (!validText(handoffId, 128) || !validText(taskId, 96) ||
      !validText(targetAgentId, 96)) return deny("delegated_stable_assignment_input_invalid");
  if (!handoffReadback || handoffReadback.integrity?.verified !== true ||
      handoffReadback.integrity?.readOnly !== true || !Array.isArray(handoffReadback.handoffs)) {
    return deny("verified_read_only_delegation_journal_required");
  }
  if (!missionReadback || missionReadback.integrity?.verified !== true ||
      missionReadback.integrity?.readOnly !== true ||
      !missionReadback.mission || typeof missionReadback.mission !== "object") {
    return deny("verified_read_only_mission_envelope_required");
  }
  const matching = handoffReadback.handoffs.filter(item => item?.handoffId === handoffId);
  if (matching.length !== 1) return deny("delegation_handoff_not_found_or_ambiguous");
  const handoff = matching[0];
  const mission = missionReadback.mission;
  if (handoff.state !== "admitted" || handoff.missionId !== mission.missionId ||
      handoff.parentTaskId !== taskId || handoff.targetAgentId !== targetAgentId) {
    return deny("delegation_handoff_context_mismatch");
  }
  const expectedRootMissionId = mission.rootMissionId ?? mission.missionId;
  if (handoff.rootMissionId !== expectedRootMissionId) {
    return deny("delegation_handoff_root_mission_mismatch");
  }
  const delegation = evaluateVcsAgentDelegationAdmission({
    registryReadback: identityRegistryReadback, verifiedDelegatorPrincipal,
    missionReadback, targetAgentId, delegatorScope: handoff.delegatorScope,
    targetScope: handoff.targetScope, now
  });
  if (!delegation.admitted) return deny("delegation_revalidation_denied:" + delegation.reason);
  if (handoff.delegatorAgentId !== delegation.delegatorAgentId ||
      handoff.delegatorRoleId !== delegation.delegatorRoleId ||
      handoff.delegatorRoleBindingVersion !== delegation.delegatorRoleBindingVersion ||
      handoff.targetRoleId !== delegation.targetRoleId ||
      handoff.targetRoleBindingVersion !== delegation.targetRoleBindingVersion) {
    return deny("delegation_handoff_identity_or_role_mismatch");
  }
  const assignment = evaluateVcsStableAgentAssignmentAdmission({
    identityRegistryReadback, bindingReadback, readinessReadback, taskId,
    targetAgentId, verifiedDelegatorPrincipal
  });
  if (!assignment.ok) return deny("stable_assignment_revalidation_denied:" + assignment.reason);
  return Object.freeze({
    admitted: true, handoffId: handoff.handoffId, missionId: delegation.missionId,
    rootMissionId: handoff.rootMissionId, parentTaskId: taskId,
    stableAgentId: assignment.stableAgentId, runtimeAgentId: assignment.runtimeAgentId,
    delegatorAgentId: assignment.delegatorAgentId,
    delegatorRoleId: assignment.delegatorRoleId, targetRoleId: assignment.roleId,
    roleBindingVersion: assignment.roleBindingVersion,
    safety: Object.freeze({
      persistedHandoffMatched: true, delegationRevalidated: true,
      stableIdentityResolved: true, runtimeBindingVerified: true,
      taskCandidateVerified: true, organizationalDelegationVerified: true,
      orchestrationAssignmentPersisted: false, taskDispatched: false,
      executionAuthorized: false, externalProviderCalls: false
    })
  });
}
