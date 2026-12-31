import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateVcsRoleDelegation,
  getVcsOrganizationalRole,
  getVcsAgentOrganizationalRoleId,
  isVcsRuntimeRole,
  listVcsOrganizationalRoles,
  VCS_ROLE_CONTRACT_VERSION
} from "../src/agents/agent-organizational-role-contracts.js";

test("publishes a versioned role hierarchy with the Founder above Central Intelligence", () => {
  assert.equal(VCS_ROLE_CONTRACT_VERSION, "1.1.0");
  assert.equal(getVcsOrganizationalRole("central_intelligence").reportsTo, "founder_owner");
  assert.equal(getVcsOrganizationalRole("senior_engineering_agent").reportsTo, "central_intelligence");
  assert.ok(listVcsOrganizationalRoles().length >= 13);
});

test("Central Intelligence may delegate to Senior Engineering and domain leads only", () => {
  assert.equal(evaluateVcsRoleDelegation({
    requesterRoleId: "central_intelligence",
    targetRoleId: "senior_engineering_agent"
  }).allowed, true);
  assert.equal(evaluateVcsRoleDelegation({
    requesterRoleId: "central_intelligence",
    targetRoleId: "repository_engineering_agent"
  }).reason, "delegation_not_in_role_contract");
});

test("Senior Engineering may delegate to specialist fixer and specialist execution roles", () => {
  for (const targetRoleId of ["repository_engineering_agent", "specialist_fixer_agent"]) {
    assert.equal(evaluateVcsRoleDelegation({
      requesterRoleId: "senior_engineering_agent",
      targetRoleId
    }).allowed, true);
  }
  assert.equal(evaluateVcsRoleDelegation({
    requesterRoleId: "senior_engineering_agent",
    targetRoleId: "central_intelligence"
  }).reason, "delegation_not_in_role_contract");
});

test("current Project Technical Manager collaboration is not a runtime delegator", () => {
  assert.equal(isVcsRuntimeRole("project_technical_manager"), false);
  assert.equal(evaluateVcsRoleDelegation({
    requesterRoleId: "project_technical_manager",
    targetRoleId: "senior_engineering_agent"
  }).reason, "collaboration_role_is_not_runtime_delegator");
});

test("Founder-reserved actions always require Founder approval", () => {
  const result = evaluateVcsRoleDelegation({
    requesterRoleId: "central_intelligence",
    targetRoleId: "senior_engineering_agent",
    action: "production_deploy"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.requiredApproverRoleId, "founder_owner");
});

test("unknown roles fail closed and successful delegation grants no runtime authority", () => {
  assert.equal(evaluateVcsRoleDelegation({
    requesterRoleId: "unknown_role",
    targetRoleId: "senior_engineering_agent"
  }).reason, "requester_role_unknown");
  const result = evaluateVcsRoleDelegation({
    requesterRoleId: "central_intelligence",
    targetRoleId: "senior_engineering_agent"
  });
  assert.equal(result.runtimeProvisioning, false);
  assert.equal(result.toolGrant, false);
  assert.equal(result.executionAuthorized, false);
});

test("maps only explicitly registered runtime agents to organizational roles", () => {
  assert.equal(getVcsAgentOrganizationalRoleId("technology_operator"), "debugging_agent");
  assert.equal(getVcsAgentOrganizationalRoleId("quality_reviewer"), "qa_test_agent");
  assert.equal(getVcsAgentOrganizationalRoleId("creative_director"), null);
});

test("returned role metadata cannot mutate the internal registry", () => {
  const role = getVcsOrganizationalRole("central_intelligence");
  role.mayDelegateTo.push("founder_owner");
  assert.equal(getVcsOrganizationalRole("central_intelligence").mayDelegateTo.includes("founder_owner"), false);
});
