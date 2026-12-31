import test from "node:test";
import assert from "node:assert/strict";
import { validateVcsAgentMissionRouteJournalSnapshot } from "../src/agents/agent-mission-route-journal-contract.js";

const missionId = "mission-readback-001";
const rootMissionId = "root-readback-001";
const qa = "vcs-agent-qa-01";
const senior = "vcs-agent-senior-01";
const fixer = "vcs-agent-fixer-01";
const reviewer = "vcs-agent-qa-reviewer-01";
const central = "vcs-agent-central-01";

function route(sequence, routeType, values = {}) {
  return {
    routeId: "00000000-0000-4000-8000-" + String(sequence).padStart(12, "0"),
    missionId, rootMissionId, routeSequence: sequence, routeType,
    taskId: "task-" + sequence, parentTaskId: null,
    sourceAgentId: qa, sourceRoleId: "qa_test_agent",
    sourceRoleBindingVersion: 1,
    targetAgentId: senior, targetRoleId: "senior_engineering_agent",
    targetRoleBindingVersion: 1,
    findingId: "finding-001", reviewedAgentId: null,
    idempotencyKey: "route-key-" + sequence,
    createdAt: "2026-12-31 18:00:00",
    ...values
  };
}

function validChain() {
  return [
    route(1, "qa_finding_to_senior", {
      taskId: "root-task", sourceAgentId: qa, sourceRoleId: "qa_test_agent",
      targetAgentId: senior, targetRoleId: "senior_engineering_agent"
    }),
    route(2, "senior_to_specialist_fixer", {
      taskId: "fix-task", parentTaskId: "root-task",
      sourceAgentId: senior, sourceRoleId: "senior_engineering_agent",
      targetAgentId: fixer, targetRoleId: "specialist_fixer_agent"
    }),
    route(3, "specialist_fixer_result_to_senior", {
      taskId: "fix-task", parentTaskId: "root-task",
      sourceAgentId: fixer, sourceRoleId: "specialist_fixer_agent",
      targetAgentId: senior, targetRoleId: "senior_engineering_agent"
    }),
    route(4, "senior_to_qa_reverification", {
      taskId: "fix-task", parentTaskId: "root-task",
      sourceAgentId: senior, sourceRoleId: "senior_engineering_agent",
      targetAgentId: qa, targetRoleId: "qa_test_agent",
      reviewedAgentId: reviewer
    }),
    route(5, "senior_final_result_to_central", {
      taskId: "fix-task", parentTaskId: "root-task",
      sourceAgentId: senior, sourceRoleId: "senior_engineering_agent",
      targetAgentId: central, targetRoleId: "central_intelligence"
    })
  ];
}

test("accepts a complete route chain with exact finding lineage and independent QA", () => {
  const snapshot = validateVcsAgentMissionRouteJournalSnapshot({
    missionId, routes: validChain()
  });
  assert.equal(snapshot.routeCount, 5);
  assert.equal(snapshot.integrity.lineageVerified, true);
  assert.equal(snapshot.safety.executed, false);
});

test("accepts an empty route journal as a valid read-only snapshot", () => {
  const snapshot = validateVcsAgentMissionRouteJournalSnapshot({ missionId, routes: [] });
  assert.equal(snapshot.routeCount, 0);
});

test("rejects a fixer result whose finding differs from its dispatch", () => {
  const routes = validChain();
  routes[2] = { ...routes[2], findingId: "finding-other" };
  assert.throws(() => validateVcsAgentMissionRouteJournalSnapshot({ missionId, routes }),
    /exact dispatch lineage/);
});

test("rejects QA re-verification with a reviewer from the fixer chain", () => {
  const routes = validChain();
  routes[3] = { ...routes[3], reviewedAgentId: fixer };
  assert.throws(() => validateVcsAgentMissionRouteJournalSnapshot({ missionId, routes }),
    /reviewer independence/);
});

test("rejects final reporting for a different finding", () => {
  const routes = validChain();
  routes[4] = { ...routes[4], findingId: "finding-other" };
  assert.throws(() => validateVcsAgentMissionRouteJournalSnapshot({ missionId, routes }),
    /matching independent QA/);
});

test("rejects a broken sequence, duplicate key, or changed root mission", () => {
  const brokenSequence = validChain();
  brokenSequence[2] = { ...brokenSequence[2], routeSequence: 9 };
  assert.throws(() => validateVcsAgentMissionRouteJournalSnapshot({
    missionId, routes: brokenSequence
  }), /malformed/);

  const duplicateKey = validChain();
  duplicateKey[1] = { ...duplicateKey[1], idempotencyKey: duplicateKey[0].idempotencyKey };
  assert.throws(() => validateVcsAgentMissionRouteJournalSnapshot({
    missionId, routes: duplicateKey
  }), /duplicate route identity/);

  const changedRoot = validChain();
  changedRoot[2] = { ...changedRoot[2], rootMissionId: "other-root" };
  assert.throws(() => validateVcsAgentMissionRouteJournalSnapshot({
    missionId, routes: changedRoot
  }), /root mission identity changed/);
});
