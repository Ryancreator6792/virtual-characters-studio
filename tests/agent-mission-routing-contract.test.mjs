import test from "node:test";
import assert from "node:assert/strict";
import { evaluateVcsMissionRoute } from "../src/agents/agent-mission-routing-contract.js";

const principal = (id, roleId) => ({
  authenticated: true,
  type: "agent",
  id,
  roleId
});

const base = {
  missionId: "mission-001",
  taskId: "task-002",
  sourcePrincipal: principal("quality-reviewer-01", "qa_test_agent"),
  targetAgentId: "senior-engineer-01",
  targetRoleId: "senior_engineering_agent",
  findingId: "finding-001"
};

test("routes independent QA findings to Senior Engineering", () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior"
  });
  assert.equal(result.allowed, true);
  assert.equal(result.route.sourceAgentId, "quality-reviewer-01");
  assert.equal(result.route.targetAgentId, "senior-engineer-01");
  assert.equal(result.safety.dispatched, false);
});

test("Senior Engineering routes a diagnosed finding to a specialist fixer", () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal: principal("senior-engineer-01", "senior_engineering_agent"),
    targetAgentId: "fixer-repository-01",
    targetRoleId: "specialist_fixer_agent",
    parentTaskId: "task-001"
  });
  assert.equal(result.allowed, true);
  assert.equal(result.route.parentTaskId, "task-001");
});

test("fixer results return to Senior Engineering rather than directly closing the mission", () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "specialist_fixer_result_to_senior",
    sourcePrincipal: principal("fixer-repository-01", "specialist_fixer_agent"),
    targetAgentId: "senior-engineer-01",
    targetRoleId: "senior_engineering_agent",
    parentTaskId: "task-001",
    findingId: null
  });
  assert.equal(result.allowed, true);
});

test("Senior Engineering sends fixes to independent QA for re-verification", () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_qa_reverification",
    sourcePrincipal: principal("senior-engineer-01", "senior_engineering_agent"),
    targetAgentId: "qa-reviewer-02",
    targetRoleId: "qa_test_agent",
    parentTaskId: "task-001",
    reviewedAgentId: "fixer-repository-01",
    findingId: null
  });
  assert.equal(result.allowed, true);
});

test("Senior Engineering returns the consolidated result to Central Intelligence", () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_final_result_to_central",
    sourcePrincipal: principal("senior-engineer-01", "senior_engineering_agent"),
    targetAgentId: "central-intelligence-01",
    targetRoleId: "central_intelligence",
    parentTaskId: "task-001",
    findingId: null
  });
  assert.equal(result.allowed, true);
});

test("rejects unauthenticated, self-routed, and unknown-role routes", () => {
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    sourcePrincipal: { ...base.sourcePrincipal, authenticated: false }
  }).reason, "verified_agent_principal_required");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    targetAgentId: base.sourcePrincipal.id
  }).reason, "self_routing_not_allowed");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    targetRoleId: "unknown_role"
  }).reason, "mission_route_target_role_unknown");
});

test("rejects QA bypass, non-fixer targets, and missing finding provenance", () => {
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal: principal("senior-engineer-01", "senior_engineering_agent"),
    targetAgentId: "qa-reviewer-02",
    targetRoleId: "qa_test_agent",
    parentTaskId: "task-001"
  }).reason, "target_is_not_an_approved_fixer_role");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    findingId: null
  }).reason, "mission_route_qa_finding_required");
});

test("rejects self-review and missing parent task links", () => {
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_qa_reverification",
    sourcePrincipal: principal("senior-engineer-01", "senior_engineering_agent"),
    targetAgentId: "fixer-repository-01",
    targetRoleId: "qa_test_agent",
    parentTaskId: "task-001",
    reviewedAgentId: "fixer-repository-01",
    findingId: null
  }).reason, "independent_qa_reviewer_required");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal: principal("senior-engineer-01", "senior_engineering_agent"),
    targetAgentId: "fixer-repository-01",
    targetRoleId: "specialist_fixer_agent",
    parentTaskId: null
  }).reason, "mission_route_parent_task_required");
});
