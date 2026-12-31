import test from "node:test";
import assert from "node:assert/strict";
import { appendVcsAgentMissionRouteFromD1 } from "../src/agents/agent-mission-route-admission-store.js";

function emptyDatabase() {
  const calls = [];
  const writes = [];
  return {
    calls, writes,
    prepare(sql) {
      calls.push(sql);
      return {
        bind() { return this; },
        async all() { return { results: [] }; },
        async first() { return null; },
        async run() { writes.push(sql); return { success: true, meta: { changes: 1 } }; }
      };
    },
    async batch(statements) {
      writes.push(...statements);
      return [];
    }
  };
}

test("route append reads canonical D1 identity and mission records and rejects missing mission", async () => {
  const db = emptyDatabase();
  await assert.rejects(
    appendVcsAgentMissionRouteFromD1({
      db,
      missionId: "mission-not-present",
      sourcePrincipal: null,
      routeType: "senior_to_fixer",
      taskId: "task-001",
      targetAgentId: "vcs-agent-specialist-fixer-01",
      targetRoleId: "specialist_fixer_agent",
      idempotencyKey: "route-test-001",
      now: 1
    }),
    /mission_envelope_not_found/
  );
  assert.equal(db.calls.length, 5);
  assert.equal(db.writes.length, 0);
  assert.ok(db.calls.some(sql => sql.includes("agent_identity_registry")));
  assert.ok(db.calls.some(sql => sql.includes("agent_mission_envelopes")));
  assert.ok(db.calls.some(sql => sql.includes("agent_mission_envelope_events")));
});

test("route append rejects invalid database and mission identifiers before reads", async () => {
  await assert.rejects(
    appendVcsAgentMissionRouteFromD1({ db: {}, missionId: "mission-1" }),
    /D1 database with atomic batch support is required/
  );
  const db = emptyDatabase();
  await assert.rejects(
    appendVcsAgentMissionRouteFromD1({ db, missionId: "bad\\nmission" }),
    /Mission ID is invalid/
  );
  assert.equal(db.calls.length, 0);
});
