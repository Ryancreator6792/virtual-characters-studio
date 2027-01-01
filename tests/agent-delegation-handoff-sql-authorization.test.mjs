import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0029_agent_delegation_handoff_journal.sql",
  "migrations/0033_agent_mission_envelope_registry.sql",
  "migrations/0036_agent_delegation_handoff_current_authorization.sql",
  "migrations/0067_agent_delegation_handoff_parent_reference_nonblank.sql",
  "migrations/0068_agent_delegation_handoff_attribution_nonblank.sql"
];
const missionId = "mission-delegation-sql-001";
const sourceId = "vcs-agent-senior-engineering-01";
const targetId = "vcs-agent-specialist-fixer-01";
const centralId = "vcs-agent-central-intelligence-01";
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function setup({ expiresAt = Date.now() + 60_000 } = {}) {
  const db = new DatabaseSync(":memory:");
  for (const path of migrations) db.exec(readFileSync(path, "utf8"));
  const addIdentity = db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, ?, '2026-12-31T00:00:00Z', 'fixture')"
  );
  const addCredential = db.prepare(
    "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, '2026-12-31T00:00:00Z', 'fixture')"
  );
  const addIdentityEvent = db.prepare(
    "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 1, 'scope_granted', ?, 'fixture', 'fixture', '2026-12-31T00:00:00Z')"
  );
  const identities = [
    [sourceId, "senior_engineering_agent", "source-key", "a".repeat(64), "mission:delegate"],
    [targetId, "specialist_fixer_agent", "target-key", "b".repeat(64), "mission:accept_delegation"],
    [centralId, "central_intelligence", "central-key", "c".repeat(64), "mission:accept_delegation"]
  ];
  identities.forEach(([id, role, key, fingerprint, scope], index) => {
    addIdentity.run(id, role);
    addCredential.run(key, id, fingerprint);
    addIdentityEvent.run(uuid(index + 1), id, scope);
  });

  db.prepare(
    "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, '2026-12-31T00:00:00Z', 'fixture')"
  ).run(missionId, "root-" + missionId, expiresAt);
  const addMissionEvent = db.prepare(
    "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, agent_id, scope, actor, reason_code, created_at) VALUES (?, ?, ?, ?, ?, ?, 'fixture', 'fixture', '2026-12-31T00:00:00Z')"
  );
  addMissionEvent.run(uuid(10), missionId, 1, "mission_activated", null, null);
  addMissionEvent.run(uuid(11), missionId, 2, "agent_authorized", sourceId, null);
  addMissionEvent.run(uuid(12), missionId, 3, "agent_authorized", targetId, null);
  addMissionEvent.run(uuid(13), missionId, 4, "agent_authorized", centralId, null);
  addMissionEvent.run(uuid(14), missionId, 5, "scope_granted", null, "mission:delegate");
  addMissionEvent.run(uuid(15), missionId, 6, "scope_granted", null, "mission:accept_delegation");
  return db;
}

function insertHandoff(db, overrides = {}) {
  const row = {
    handoffId: uuid(99), missionId, rootMissionId: "root-" + missionId,
    parentTaskId: "task-root-001",
    delegatorId: sourceId, delegatorRole: "senior_engineering_agent",
    delegatorVersion: 1, targetId, targetRole: "specialist_fixer_agent",
    targetVersion: 1, delegatorScope: "mission:delegate",
    targetScope: "mission:accept_delegation",
    key: "delegation-sql-key-001", reason: "bounded_internal_fix",
    ...overrides
  };
  db.prepare(`
    INSERT INTO agent_delegation_handoff_journal (
      handoff_id, mission_id, root_mission_id, parent_task_id,
      delegator_agent_id, delegator_role_id, delegator_role_binding_version,
      target_agent_id, target_role_id, target_role_binding_version,
      delegator_scope, target_scope, idempotency_key, reason_code, state
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admitted')
  `).run(row.handoffId, row.missionId, row.rootMissionId, row.parentTaskId,
    row.delegatorId, row.delegatorRole, row.delegatorVersion, row.targetId,
    row.targetRole, row.targetVersion, row.delegatorScope, row.targetScope,
    row.key, row.reason);
}

test("accepts an authorized Senior Engineering to specialist fixer handoff", () => {
  const db = setup();
  assert.doesNotThrow(() => insertHandoff(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_delegation_handoff_journal").get().count, 1);
  db.close();
});

test("rejects a revoked mission after application admission", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 7, 'mission_revoked', 'fixture', 'revoked', '2026-12-31T00:00:01Z')")
    .run(uuid(16), missionId);
  assert.throws(() => insertHandoff(db), /current authorization/);
  db.close();
});

test("rejects source mission authorization revoked after admission", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, agent_id, actor, reason_code, created_at) VALUES (?, ?, 7, 'agent_unauthorized', ?, 'fixture', 'revoked', '2026-12-31T00:00:01Z')")
    .run(uuid(17), missionId, sourceId);
  assert.throws(() => insertHandoff(db), /current authorization/);
  db.close();
});

test("rejects a target whose accept-delegation scope was revoked", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 2, 'scope_revoked', 'mission:accept_delegation', 'fixture', 'revoked', '2026-12-31T00:00:01Z')")
    .run(uuid(18), targetId);
  assert.throws(() => insertHandoff(db), /current authorization/);
  db.close();
});

test("rejects a changed target role binding version", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, role_id, role_binding_version, actor, reason_code, created_at) VALUES (?, ?, 2, 'role_bound', 'database_integrity_agent', 2, 'fixture', 'role-change', '2026-12-31T00:00:01Z')")
    .run(uuid(19), targetId);
  assert.throws(() => insertHandoff(db), /current authorization/);
  db.close();
});

test("rejects disabled or credential-revoked delegators", () => {
  const disabled = setup();
  disabled.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'fixture', 'disabled', '2026-12-31T00:00:01Z')")
    .run(uuid(20), sourceId);
  assert.throws(() => insertHandoff(disabled), /current authorization/);
  disabled.close();

  const revoked = setup();
  revoked.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'source-key', 'fixture', 'revoked', '2026-12-31T00:00:01Z')")
    .run(uuid(21), sourceId);
  assert.throws(() => insertHandoff(revoked), /current authorization/);
  revoked.close();
});

test("rejects a role pair outside the organizational delegation contract", () => {
  const db = setup();
  assert.throws(() => insertHandoff(db, {
    targetId: centralId, targetRole: "central_intelligence",
    key: "delegation-invalid-role-pair"
  }), /current authorization/);
  db.close();
});

test("rejects expired missions and caller-selected scope substitutions", () => {
  const expired = setup({ expiresAt: Date.now() - 1 });
  assert.throws(() => insertHandoff(expired), /current authorization/);
  expired.close();

  const wrongScope = setup();
  assert.throws(() => insertHandoff(wrongScope, {
    delegatorScope: "mission:route",
    key: "delegation-wrong-scope"
  }), /current authorization/);
  wrongScope.close();
});


test("rejects whitespace-only optional delegation parent task references", () => {
  for (const parentTaskId of [" ", "\t\n", "\r\n\t"]) {
    const db = setup();
    assert.throws(
      () => insertHandoff(db, { parentTaskId }),
      /delegation handoff parent task reference must be nonblank/
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_delegation_handoff_journal").get().count,
      0
    );
    db.close();
  }
});

test("permits NULL optional delegation parent task references", () => {
  const db = setup();
  assert.doesNotThrow(() => insertHandoff(db, { parentTaskId: null }));
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_delegation_handoff_journal").get().count,
    1
  );
  db.close();
});


test("rejects whitespace-only delegation idempotency keys and reason codes", () => {
  for (const value of [" ", "\\t\\n", "\\r\\n\\t"]) {
    for (const overrides of [{ key: value }, { reason: value }]) {
      const db = setup();
      assert.throws(
        () => insertHandoff(db, overrides),
        /delegation handoff attribution fields must be nonblank/
      );
      assert.equal(
        db.prepare("SELECT COUNT(*) AS count FROM agent_delegation_handoff_journal").get().count,
        0
      );
      db.close();
    }
  }
});

test("accepts nonblank delegation idempotency keys and reason codes", () => {
  const db = setup();
  assert.doesNotThrow(() => insertHandoff(db, {
    key: "delegation-valid-idempotency-key",
    reason: "bounded_internal_fix"
  }));
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_delegation_handoff_journal").get().count,
    1
  );
  db.close();
});
