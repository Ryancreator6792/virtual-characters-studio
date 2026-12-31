import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const dbMigrations = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0032_agent_mission_route_journal.sql",
  "migrations/0033_agent_mission_envelope_registry.sql",
  "migrations/0034_agent_mission_route_current_authorization.sql",
  "migrations/0035_agent_mission_route_topology.sql"
];
const missionId = "mission-route-topology-001";
const ids = {
  qa: "vcs-agent-qa-01",
  senior: "vcs-agent-senior-01",
  fixer: "vcs-agent-fixer-01",
  central: "vcs-agent-central-01",
  reviewer: "vcs-agent-qa-reviewer-01"
};
const roles = {
  [ids.qa]: "qa_test_agent",
  [ids.senior]: "senior_engineering_agent",
  [ids.fixer]: "specialist_fixer_agent",
  [ids.central]: "central_intelligence",
  [ids.reviewer]: "qa_test_agent"
};
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function setup() {
  const db = new DatabaseSync(":memory:");
  for (const path of dbMigrations) db.exec(readFileSync(path, "utf8"));
  const insertIdentity = db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, ?, ?, ?)"
  );
  const insertCredential = db.prepare(
    "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, ?, ?)"
  );
  const insertIdentityEvent = db.prepare(
    "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 1, 'scope_granted', 'mission:route', 'fixture', 'fixture', '2026-12-31T00:00:00Z')"
  );
  let seq = 1;
  for (const [agentId, roleId] of Object.entries(roles)) {
    insertIdentity.run(agentId, roleId, "2026-12-31T00:00:00Z", "fixture");
    insertCredential.run("key-" + agentId, agentId, "a".repeat(64 - String(seq).length) + String(seq), "2026-12-31T00:00:00Z", "fixture");
    insertIdentityEvent.run(uuid(seq++), agentId);
  }
  db.prepare(
    "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, ?, ?)"
  ).run(missionId, "root-" + missionId, Date.now() + 60_000, "2026-12-31T00:00:00Z", "fixture");
  const insertMissionEvent = db.prepare(
    "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, agent_id, scope, actor, reason_code, created_at) VALUES (?, ?, ?, ?, ?, ?, 'fixture', 'fixture', '2026-12-31T00:00:00Z')"
  );
  insertMissionEvent.run(uuid(20), missionId, 1, "mission_activated", null, null);
  let eventSequence = 2;
  for (const agentId of Object.keys(roles)) {
    insertMissionEvent.run(uuid(20 + eventSequence), missionId, eventSequence++, "agent_authorized", agentId, null);
  }
  insertMissionEvent.run(uuid(30), missionId, eventSequence, "scope_granted", null, "mission:route");
  return db;
}

function insertRoute(db, overrides = {}) {
  const route = {
    routeId: uuid(99),
    missionId,
    rootMissionId: "root-" + missionId,
    routeSequence: 1,
    routeType: "qa_finding_to_senior",
    taskId: "task-topology-001",
    parentTaskId: null,
    sourceId: ids.qa,
    sourceRole: "qa_test_agent",
    sourceVersion: 1,
    targetId: ids.senior,
    targetRole: "senior_engineering_agent",
    targetVersion: 1,
    findingId: "finding-topology-001",
    reviewedAgentId: null,
    key: "route-topology-001",
    ...overrides
  };
  db.prepare(`
    INSERT INTO agent_mission_route_journal (
      route_id, mission_id, root_mission_id, route_sequence, route_type,
      task_id, parent_task_id, source_agent_id, source_role_id,
      source_role_binding_version, target_agent_id, target_role_id,
      target_role_binding_version, finding_id, reviewed_agent_id, idempotency_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(route.routeId, route.missionId, route.rootMissionId, route.routeSequence,
    route.routeType, route.taskId, route.parentTaskId, route.sourceId,
    route.sourceRole, route.sourceVersion, route.targetId, route.targetRole,
    route.targetVersion, route.findingId, route.reviewedAgentId, route.key);
}

test("accepts a valid QA finding route to Senior Engineering", () => {
  const db = setup();
  assert.doesNotThrow(() => insertRoute(db));
  db.close();
});

test("rejects a QA finding route with a mismatched source role", () => {
  const db = setup();
  assert.throws(() => insertRoute(db, { sourceRole: "senior_engineering_agent" }), /topology or independent reviewer/);
  db.close();
});

test("rejects senior delegation to a role outside the approved fixer set", () => {
  const db = setup();
  assert.throws(() => insertRoute(db, {
    routeType: "senior_to_specialist_fixer",
    sourceId: ids.senior, sourceRole: "senior_engineering_agent",
    targetId: ids.central, targetRole: "central_intelligence",
    parentTaskId: "task-parent-001", findingId: "finding-topology-001"
  }), /topology or independent reviewer/);
  db.close();
});

test("rejects fixer result routes from a non-fixer role", () => {
  const db = setup();
  assert.throws(() => insertRoute(db, {
    routeType: "specialist_fixer_result_to_senior",
    sourceId: ids.qa, sourceRole: "qa_test_agent",
    targetId: ids.senior, targetRole: "senior_engineering_agent",
    parentTaskId: "task-parent-001", findingId: null
  }), /topology or independent reviewer/);
  db.close();
});

test("accepts re-verification only with a distinct active authorized QA reviewer", () => {
  const db = setup();
  assert.doesNotThrow(() => insertRoute(db, {
    routeType: "senior_to_qa_reverification",
    sourceId: ids.senior, sourceRole: "senior_engineering_agent",
    targetId: ids.qa, targetRole: "qa_test_agent",
    parentTaskId: "task-parent-001", findingId: null,
    reviewedAgentId: ids.reviewer
  }));
  db.close();
});

test("rejects re-verification when reviewer is the target or is not a registered QA identity", () => {
  const db = setup();
  assert.throws(() => insertRoute(db, {
    routeType: "senior_to_qa_reverification",
    sourceId: ids.senior, sourceRole: "senior_engineering_agent",
    targetId: ids.qa, targetRole: "qa_test_agent",
    parentTaskId: "task-parent-001", findingId: null,
    reviewedAgentId: ids.qa
  }), /topology or independent reviewer/);
  assert.throws(() => insertRoute(db, {
    routeType: "senior_to_qa_reverification",
    sourceId: ids.senior, sourceRole: "senior_engineering_agent",
    targetId: ids.qa, targetRole: "qa_test_agent",
    parentTaskId: "task-parent-001", findingId: null,
    reviewedAgentId: "vcs-agent-qa-missing-01",
    key: "route-topology-002"
  }), /topology or independent reviewer/);
  db.close();
});

test("rejects a final-result route without a parent task", () => {
  const db = setup();
  assert.throws(() => insertRoute(db, {
    routeType: "senior_final_result_to_central",
    sourceId: ids.senior, sourceRole: "senior_engineering_agent",
    targetId: ids.central, targetRole: "central_intelligence",
    parentTaskId: null, findingId: null
  }), /topology or independent reviewer/);
  db.close();
});
