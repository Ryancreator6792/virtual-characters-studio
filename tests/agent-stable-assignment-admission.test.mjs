import test from "node:test";
import assert from "node:assert/strict";
import { evaluateVcsStableAgentAssignmentAdmission } from "../src/agents/agent-stable-assignment-admission.js";

const identity = {
  agentId: "vcs-agent-debugger-001", roleId: "debugging_agent", status: "active",
  createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
  credentialKeyIds: ["key-debugger-1"], scopes: ["mission:accept_delegation"]
};
const delegatorIdentity = {
  agentId: "vcs-agent-senior-engineer-001", roleId: "senior_engineering_agent", status: "active",
  createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
  credentialKeyIds: ["key-senior-1"], scopes: ["mission:delegate"]
};
const identityRegistryReadback = {
  records: [identity, delegatorIdentity], integrity: { verified: true, readOnly: true }
};
const binding = {
  agentId: identity.agentId, runtimeAgentId: "technology_operator",
  roleId: identity.roleId, identityRoleBindingVersion: 1,
  status: "active", createdAt: "2026-12-31T00:00:00Z"
};
const bindingReadback = {
  records: [binding], integrity: { verified: true, readOnly: true }
};
const readinessReadback = {
  decisions: [{
    taskId: "diagnose", readiness: "candidate_ready_for_assignment_review",
    candidateAgentIds: ["technology_operator"]
  }],
  safety: { readOnly: true, automaticAssignment: false, automaticExecution: false }
};
function input(overrides = {}) {
  return {
    identityRegistryReadback, bindingReadback, readinessReadback,
    taskId: "diagnose", targetAgentId: identity.agentId,
    delegatorAgentId: delegatorIdentity.agentId, ...overrides
  };
}

test("resolves stable identity through its explicit runtime binding", () => {
  const result = evaluateVcsStableAgentAssignmentAdmission(input());
  assert.equal(result.ok, true);
  assert.equal(result.stableAgentId, identity.agentId);
  assert.equal(result.runtimeAgentId, "technology_operator");
  assert.equal(result.safety.assignmentPersisted, false);
  assert.equal(result.safety.executionAuthorized, false);
});

test("rejects unknown, inactive, or unbound stable identities", () => {
  assert.equal(evaluateVcsStableAgentAssignmentAdmission(input({
    targetAgentId: "vcs-agent-unknown-001"
  })).reason, "stable_agent_identity_unknown");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission(input({
    identityRegistryReadback: { ...identityRegistryReadback, records: [{ ...identity, status: "disabled" }] }
  })).reason, "stable_agent_identity_not_active");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission(input({
    bindingReadback: { ...bindingReadback, records: [] }
  })).reason, "stable_agent_runtime_binding_missing");
});

test("rejects role-version mismatch and non-candidate runtime bindings", () => {
  assert.equal(evaluateVcsStableAgentAssignmentAdmission(input({
    bindingReadback: { ...bindingReadback, records: [{ ...binding, identityRoleBindingVersion: 2 }] }
  })).reason, "agent_runtime_binding_identity_role_version_mismatch");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission(input({
    readinessReadback: { ...readinessReadback, decisions: [{
      ...readinessReadback.decisions[0], candidateAgentIds: ["quality_reviewer"]
    }] }
  })).reason, "bound_runtime_agent_not_a_task_candidate");
});

test("rejects unauthorized delegation and unverified readbacks", () => {
  const qaIdentity = {
    agentId: "vcs-agent-qa-lead-001", roleId: "qa_independent_verification_lead", status: "active",
    createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
    credentialKeyIds: ["key-qa-1"], scopes: ["mission:delegate"]
  };
  assert.match(evaluateVcsStableAgentAssignmentAdmission(input({
    identityRegistryReadback: { ...identityRegistryReadback, records: [...identityRegistryReadback.records, qaIdentity] },
    delegatorAgentId: qaIdentity.agentId
  })).reason, /^organizational_delegation_denied:/);
  assert.equal(evaluateVcsStableAgentAssignmentAdmission(input({
    bindingReadback: { ...bindingReadback, integrity: { verified: false, readOnly: true } }
  })).reason, "verified_read_only_runtime_binding_snapshot_required");
});
