import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateVcsAgentMissionScopeAdmissionFromD1,
  evaluateVcsAgentDelegationAdmissionFromD1
} from "../src/agents/agent-mission-admission-store.js";

function emptyDatabase() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push(sql);
      return {
        bind() { return this; },
        async all() { return { results: [] }; }
      };
    }
  };
}

test("D1 mission scope admission rejects an unknown mission from canonical storage", async () => {
  const db = emptyDatabase();
  const result = await evaluateVcsAgentMissionScopeAdmissionFromD1({
    db, missionId: "mission-not-present", verifiedPrincipal: null,
    requiredScope: "mission:inspect", now: 1
  });
  assert.deepEqual(result, {
    admitted: false,
    reason: "mission_envelope_not_found"
  });
  assert.equal(db.calls.length, 5);
  assert.ok(db.calls.some(sql => sql.includes("agent_identity_registry")));
  assert.ok(db.calls.some(sql => sql.includes("agent_mission_envelopes")));
  assert.ok(db.calls.some(sql => sql.includes("agent_mission_envelope_events")));
});

test("D1 delegation admission rejects an unknown mission from canonical storage", async () => {
  const db = emptyDatabase();
  const result = await evaluateVcsAgentDelegationAdmissionFromD1({
    db, missionId: "mission-not-present", verifiedDelegatorPrincipal: null,
    targetAgentId: "vcs-agent-specialist-fixer-01", now: 1
  });
  assert.deepEqual(result, {
    admitted: false,
    reason: "mission_envelope_not_found"
  });
  assert.equal(db.calls.length, 5);
  assert.ok(db.calls.some(sql => sql.includes("agent_identity_registry")));
  assert.ok(db.calls.some(sql => sql.includes("agent_mission_envelopes")));
});

test("D1 admission rejects invalid database and mission identifiers", async () => {
  await assert.rejects(
    evaluateVcsAgentMissionScopeAdmissionFromD1({ db: {}, missionId: "m" }),
    /D1 database is required/
  );
  await assert.rejects(
    evaluateVcsAgentDelegationAdmissionFromD1({
      db: emptyDatabase(), missionId: "bad\\nmission"
    }),
    /Mission ID is invalid/
  );
});
