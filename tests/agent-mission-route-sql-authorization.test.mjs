import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrationPaths = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0032_agent_mission_route_journal.sql",
  "migrations/0033_agent_mission_envelope_registry.sql",
  "migrations/0034_agent_mission_route_current_authorization.sql",
  "migrations/0041_agent_identity_credentials_terminal_status.sql",
  "migrations/0042_agent_identity_credential_fingerprint_uniqueness.sql",
  "migrations/0043_agent_identity_credential_revocation_once.sql",
  "migrations/0044_agent_identity_status_transition_changes_state.sql",
  "migrations/0045_agent_identity_event_metadata_json_object.sql",
  "migrations/0046_agent_identity_event_attribution_nonblank.sql",
  "migrations/0047_agent_identity_scope_transition_changes_state.sql",
  "migrations/0052_agent_credential_registration_provenance.sql",
  "migrations/0053_agent_identity_creation_provenance.sql",
  "migrations/0054_agent_identity_event_timestamp_provenance.sql",
  "migrations/0055_agent_mission_envelope_event_timestamp_provenance.sql",
  "migrations/0056_agent_mission_envelope_creation_provenance.sql",
  "migrations/0057_agent_mission_envelope_event_attribution_nonblank.sql",
  "migrations/0058_agent_mission_envelope_event_canonical_id.sql",
  "migrations/0059_agent_mission_envelope_event_id_not_null.sql",
  "migrations/0060_agent_mission_envelope_id_not_null.sql",
  "migrations/0061_agent_mission_route_id_not_null.sql",
  "migrations/0062_agent_mission_route_canonical_id.sql",
  "migrations/0063_agent_mission_route_creation_timestamp_provenance.sql",
  "migrations/0064_agent_mission_route_reference_nonblank.sql",
  "migrations/0065_agent_mission_envelope_reference_nonblank.sql",
  "migrations/0066_agent_mission_route_optional_reference_nonblank.sql"
];
const sourceId = "vcs-agent-qa-01";
const targetId = "vcs-agent-senior-01";
const missionId = "mission-route-sql-001";

function setup({ expiresAt = Date.now() + 60_000 } = {}) {
  const db = new DatabaseSync(":memory:");
  for (const path of migrationPaths) db.exec(readFileSync(path, "utf8"));
  const insertIdentity = db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, ?, ?, ?)"
  );
  const insertCredential = db.prepare(
    "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, ?, ?)"
  );
  const insertIdentityEvent = db.prepare(
    "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, ?, ?, ?, 'test-fixture', 'test-fixture', '2026-12-31T00:00:00Z')"
  );
  insertIdentity.run(sourceId, "qa_test_agent", "2026-12-31T00:00:00Z", "test");
  insertIdentity.run(targetId, "senior_engineering_agent", "2026-12-31T00:00:00Z", "test");
  insertCredential.run("qa-key", sourceId, "a".repeat(64), "2026-12-31T00:00:00Z", "test");
  insertCredential.run("senior-key", targetId, "b".repeat(64), "2026-12-31T00:00:00Z", "test");
  insertIdentityEvent.run("00000000-0000-4000-8000-000000000001", sourceId, 1, "scope_granted", "mission:route");
  insertIdentityEvent.run("00000000-0000-4000-8000-000000000002", targetId, 1, "scope_granted", "mission:route");

  db.prepare(
    "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, ?, ?)"
  ).run(missionId, "root-" + missionId, expiresAt, "2026-12-31T00:00:00Z", "test");
  const insertMissionEvent = db.prepare(
    "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, agent_id, scope, actor, reason_code, created_at) VALUES (?, ?, ?, ?, ?, ?, 'test-fixture', 'test-fixture', '2026-12-31T00:00:00Z')"
  );
  insertMissionEvent.run("00000000-0000-4000-8000-000000000011", missionId, 1, "mission_activated", null, null);
  insertMissionEvent.run("00000000-0000-4000-8000-000000000012", missionId, 2, "agent_authorized", sourceId, null);
  insertMissionEvent.run("00000000-0000-4000-8000-000000000013", missionId, 3, "agent_authorized", targetId, null);
  insertMissionEvent.run("00000000-0000-4000-8000-000000000014", missionId, 4, "scope_granted", null, "mission:route");
  return db;
}

function insertRoute(db, overrides = {}) {
  const values = {
    routeId: "00000000-0000-4000-8000-000000000099",
    missionId,
    rootMissionId: "root-" + missionId,
    routeSequence: 1,
    routeType: "qa_finding_to_senior",
    taskId: "task-sql-001",
    parentTaskId: null,
    sourceId,
    sourceRole: "qa_test_agent",
    sourceVersion: 1,
    targetId,
    targetRole: "senior_engineering_agent",
    targetVersion: 1,
    findingId: "finding-sql-001",
    reviewedAgentId: null,
    key: "route-sql-001",
    createdAt: "2027-01-01T00:00:00Z",
    ...overrides
  };
  db.prepare(`
    INSERT INTO agent_mission_route_journal (
      route_id, mission_id, root_mission_id, route_sequence, route_type,
      task_id, parent_task_id, source_agent_id, source_role_id, source_role_binding_version,
      target_agent_id, target_role_id, target_role_binding_version,
      finding_id, reviewed_agent_id, idempotency_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(values.routeId, values.missionId, values.rootMissionId,
    values.routeSequence, values.routeType, values.taskId, values.parentTaskId, values.sourceId,
    values.sourceRole, values.sourceVersion, values.targetId, values.targetRole,
    values.targetVersion, values.findingId, values.reviewedAgentId, values.key, values.createdAt);
}

test("SQL boundary permits a route when mission and both identities are currently authorized", () => {
  const db = setup();
  assert.doesNotThrow(() => insertRoute(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 1);
  db.close();
});

test("SQL boundary rejects revoked mission authorization", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_revoked', 'test', 'revoked', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000015", missionId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects an identity role-binding change after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, role_id, role_binding_version, actor, reason_code, created_at) VALUES (?, ?, 2, 'role_bound', 'security_analysis_agent', 2, 'test', 'role-change', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000021", sourceId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects an identity scope revoked after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 2, 'scope_revoked', 'mission:route', 'test', 'scope-revoked', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000022", targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects an agent disabled after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'disabled', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000023", sourceId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects an agent removed from the mission after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, agent_id, actor, reason_code, created_at) VALUES (?, ?, 5, 'agent_unauthorized', ?, 'test', 'removed', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000024", missionId, targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects expired mission envelopes", () => {
  const db = setup({ expiresAt: Date.now() - 1 });
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});


test("SQL boundary rejects a revoked mission route scope after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 5, 'scope_revoked', 'mission:route', 'test', 'scope-revoked', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000025", missionId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects a source agent removed from the mission after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, agent_id, actor, reason_code, created_at) VALUES (?, ?, 5, 'agent_unauthorized', ?, 'test', 'removed', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000026", missionId, sourceId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects a target credential revoked after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'senior-key', 'test', 'credential-revoked', '2026-12-31T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000027", targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary permits routing when a replacement credential remains active after key rotation", () => {
  const db = setup();
  db.prepare(
    "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES ('senior-key-rotated', ?, 'RS256', ?, '2027-01-01T00:00:00Z', 'test')"
  ).run(targetId, "c".repeat(64));
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'senior-key', 'test', 'credential-rotation', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000028", targetId);

  assert.doesNotThrow(() => insertRoute(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 1);
  db.close();
});

test("SQL boundary permits routing when the source credential is replaced before its prior key is revoked", () => {
  const db = setup();
  db.prepare(
    "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES ('qa-key-rotated', ?, 'RS256', ?, '2027-01-01T00:00:00Z', 'test')"
  ).run(sourceId, "d".repeat(64));
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'qa-key', 'test', 'credential-rotation', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000029", sourceId);

  assert.doesNotThrow(() => insertRoute(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 1);
  db.close();
});


test("SQL boundary rejects a source credential revoked after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'qa-key', 'test', 'credential-revoked', '2027-01-01T00:00:01Z')")    .run("00000000-0000-4000-8000-000000000030", sourceId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});


test("SQL boundary permits routing when both source and target credentials are rotated", () => {
  const db = setup();
  db.prepare(
    "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES ('qa-key-dual-rotated', ?, 'RS256', ?, '2027-01-01T00:00:00Z', 'test'), ('senior-key-dual-rotated', ?, 'RS256', ?, '2027-01-01T00:00:00Z', 'test')"
  ).run(sourceId, "e".repeat(64), targetId, "f".repeat(64));
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'qa-key', 'test', 'credential-rotation', '2027-01-01T00:00:01Z'), (?, ?, 2, 'credential_key_revoked', 'senior-key', 'test', 'credential-rotation', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000031", sourceId, "00000000-0000-4000-8000-000000000032", targetId);

  assert.doesNotThrow(() => insertRoute(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 1);
  db.close();
});


test("SQL boundary rejects a revoked identity after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'revoked', 'test', 'identity-revoked', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000033", sourceId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects a retired identity after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'retired', 'test', 'identity-retired', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000034", targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});


test("SQL boundary rejects a disabled target identity after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'disabled', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000035", targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects a revoked target identity after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'revoked', 'test', 'identity-revoked', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000036", targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects a retired source identity after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'retired', 'test', 'identity-retired', '2027-01-01T00:00:01Z')")
    .run("00000000-0000-4000-8000-000000000037", sourceId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL boundary rejects a target identity role-binding change after admission readback", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, role_id, role_binding_version, actor, reason_code, created_at) VALUES (?, ?, 2, 'role_bound', 'security_analysis_agent', 2, 'test', 'role-change', '2027-01-01T00:00:02Z')")
    .run("00000000-0000-4000-8000-000000000038", targetId);
  assert.throws(() => insertRoute(db), /current authorization/);
  db.close();
});

test("SQL identity registry rejects reactivation after terminal retirement", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'retired', 'test', 'terminal-retirement', '2027-01-01T00:00:03Z')")
    .run("00000000-0000-4000-8000-000000000039", sourceId);
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 3, 'status_changed', 'active', 'test', 'reactivation-attempt', '2027-01-01T00:00:04Z')")
      .run("00000000-0000-4000-8000-000000000040", sourceId);
  }, /terminal/);
  assert.equal(db.prepare("SELECT status FROM agent_identity_events WHERE agent_id = ? AND event_type = 'status_changed' ORDER BY event_sequence DESC LIMIT 1").get(sourceId).status, "retired");
  db.close();
});


test("SQL identity registry rejects credential registration after terminal retirement or revocation", () => {
  for (const [status, eventId, credentialKey] of [
    ["retired", "00000000-0000-4000-8000-000000000041", "qa-key-after-retirement"],
    ["revoked", "00000000-0000-4000-8000-000000000042", "qa-key-after-revocation"]
  ]) {
    const db = setup();
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', ?, 'test', 'terminal-status', '2027-01-01T00:00:05Z')")
      .run(eventId, sourceId, status);
    assert.throws(() => {
      db.prepare("INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, '2027-01-01T00:00:06Z', 'test')")
        .run(credentialKey, sourceId, "9".repeat(64));
    }, /terminal/);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_credentials WHERE agent_id = ?").get(sourceId).count, 1);
    db.close();
  }
});


test("SQL identity registry preserves permanent identity tombstones", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("UPDATE agent_identity_registry SET initial_role_id = 'other_role' WHERE agent_id = ?").run(sourceId);
  }, /permanent and immutable/);
  assert.throws(() => {
    db.prepare("DELETE FROM agent_identity_registry WHERE agent_id = ?").run(sourceId);
  }, /cannot be deleted or recycled/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry WHERE agent_id = ?").get(sourceId).count, 1);
  db.close();
});

test("SQL identity registry keeps credential references immutable and non-deletable", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("UPDATE agent_identity_credentials SET credential_key_id = 'qa-key-replaced' WHERE credential_key_id = 'qa-key'").run();
  }, /credential references are immutable/);
  assert.throws(() => {
    db.prepare("DELETE FROM agent_identity_credentials WHERE credential_key_id = 'qa-key'").run();
  }, /credential references cannot be deleted/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_credentials WHERE credential_key_id = 'qa-key'").get().count, 1);
  db.close();
});

test("SQL identity registry keeps lifecycle and credential audit events append-only", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'test-disable', '2027-01-01T00:00:07Z')")
    .run("00000000-0000-4000-8000-000000000043", sourceId);
  assert.throws(() => {
    db.prepare("UPDATE agent_identity_events SET status = 'active' WHERE event_id = ?").run("00000000-0000-4000-8000-000000000043");
  }, /events are append-only/);
  assert.throws(() => {
    db.prepare("DELETE FROM agent_identity_events WHERE event_id = ?").run("00000000-0000-4000-8000-000000000043");
  }, /events are append-only/);
  assert.equal(db.prepare("SELECT status FROM agent_identity_events WHERE event_id = ?").get("00000000-0000-4000-8000-000000000043").status, "disabled");
  db.close();
});

test("SQL identity registry rejects non-contiguous audit event sequence numbers", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 3, 'status_changed', 'disabled', 'test', 'sequence-gap', '2027-01-01T00:00:08Z')")
      .run("00000000-0000-4000-8000-000000000044", sourceId);
  }, /sequence is not contiguous/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count, 1);
  db.close();
});


test("SQL identity registry rejects public-key fingerprint reuse across credential references", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES ('qa-key-duplicate-material', ?, 'RS256', ?, '2027-01-01T00:00:09Z', 'test')")
      .run(sourceId, "a".repeat(64));
  }, /fingerprint is already registered/);
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES ('senior-key-duplicate-material', ?, 'RS256', ?, '2027-01-01T00:00:09Z', 'test')")
      .run(targetId, "a".repeat(64));
  }, /fingerprint is already registered/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_credentials WHERE public_key_fingerprint = ?").get("a".repeat(64)).count, 1);
  db.close();
});


test("SQL identity registry rejects credential revocation events issued against another agent's key", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'senior-key', 'test', 'cross-agent-revocation', '2027-01-01T00:00:10Z')")
      .run("00000000-0000-4000-8000-000000000045", sourceId);
  }, /does not belong to agent identity/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ? AND event_type = 'credential_key_revoked'").get(sourceId).count, 0);
  db.close();
});


test("SQL identity registry rejects repeated revocation of the same credential key", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 2, 'credential_key_revoked', 'qa-key', 'test', 'first-revocation', '2027-01-01T00:00:11Z')")
    .run("00000000-0000-4000-8000-000000000046", sourceId);
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, credential_key_id, actor, reason_code, created_at) VALUES (?, ?, 3, 'credential_key_revoked', 'qa-key', 'test', 'duplicate-revocation', '2027-01-01T00:00:12Z')")
      .run("00000000-0000-4000-8000-000000000047", sourceId);
  }, /already been revoked/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ? AND event_type = 'credential_key_revoked' AND credential_key_id = 'qa-key'").get(sourceId).count, 1);
  assert.equal(db.prepare("SELECT MAX(event_sequence) AS sequence FROM agent_identity_events WHERE agent_id = ?").get(sourceId).sequence, 2);
  db.close();
});


test("SQL identity registry rejects duplicate lifecycle status events without changing current status", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'first-disable', '2027-01-01T00:00:13Z')")
    .run("00000000-0000-4000-8000-000000000048", sourceId);
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 3, 'status_changed', 'disabled', 'test', 'duplicate-disable', '2027-01-01T00:00:14Z')")
      .run("00000000-0000-4000-8000-000000000049", sourceId);
  }, /does not change current status/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ? AND event_type = 'status_changed'").get(sourceId).count, 1);
  assert.equal(db.prepare("SELECT MAX(event_sequence) AS sequence FROM agent_identity_events WHERE agent_id = ?").get(sourceId).sequence, 2);  db.close();
});

test("SQL identity registry permits a real lifecycle transition from disabled back to active", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'disable', '2027-01-01T00:00:15Z')")
    .run("00000000-0000-4000-8000-000000000050", sourceId);
  assert.doesNotThrow(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 3, 'status_changed', 'active', 'test', 'reactivate', '2027-01-01T00:00:16Z')")
      .run("00000000-0000-4000-8000-000000000051", sourceId);
  });
  assert.equal(db.prepare("SELECT status FROM agent_identity_events WHERE agent_id = ? AND event_type = 'status_changed' ORDER BY event_sequence DESC LIMIT 1").get(sourceId).status, "active");
  db.close();
});


test("SQL identity registry rejects malformed agent identity event metadata JSON", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, metadata_json, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'malformed-metadata', ?, '2027-01-01T00:00:17Z')")
      .run("00000000-0000-4000-8000-000000000052", sourceId, '{"source":');
  }, /metadata must be a valid JSON object/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count, 1);
  db.close();
});

test("SQL identity registry rejects valid non-object agent identity event metadata JSON", () => {
  const db = setup();
  for (const [metadata, eventId] of [
    ['[]', "00000000-0000-4000-8000-000000000053"],
    ['"text"', "00000000-0000-4000-8000-000000000054"],
    ['null', "00000000-0000-4000-8000-000000000055"]
  ]) {
    assert.throws(() => {
      db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, metadata_json, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'non-object-metadata', ?, '2027-01-01T00:00:18Z')")
        .run(eventId, sourceId, metadata);
    }, /metadata must be a valid JSON object/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count, 1);
  db.close();
});

test("SQL identity registry permits valid object metadata in append-only audit events", () => {
  const db = setup();
  assert.doesNotThrow(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, metadata_json, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'valid-metadata', ?, '2027-01-01T00:00:19Z')")
      .run("00000000-0000-4000-8000-000000000056", sourceId, '{"source":"qa","evidenceVersion":1}');
  });
  assert.equal(db.prepare("SELECT json_type(metadata_json) AS metadata_type FROM agent_identity_events WHERE event_id = ?").get("00000000-0000-4000-8000-000000000056").metadata_type, "object");
  db.close();
});


test("SQL identity registry rejects whitespace-only audit actors", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', ?, 'valid-reason', '2027-01-01T00:00:20Z')")
      .run("00000000-0000-4000-8000-000000000057", sourceId, "   ");
  }, /actor and reason code must be nonblank/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count, 1);
  db.close();
});

test("SQL identity registry rejects whitespace-only audit reason codes", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'valid-actor', ?, '2027-01-01T00:00:21Z')")
      .run("00000000-0000-4000-8000-000000000058", sourceId, " \t ");
  }, /actor and reason code must be nonblank/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count, 1);
  db.close();
});

test("SQL identity registry permits nonblank audit attribution", () => {
  const db = setup();
  assert.doesNotThrow(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', ?, ?, '2027-01-01T00:00:22Z')")
      .run("00000000-0000-4000-8000-000000000059", sourceId, "senior-engineering-agent", "approved-lifecycle-transition");
  });
  assert.equal(db.prepare("SELECT actor FROM agent_identity_events WHERE event_id = ?").get("00000000-0000-4000-8000-000000000059").actor, "senior-engineering-agent");
  db.close();
});


test("SQL identity registry rejects duplicate scope grants without changing scope history", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 2, 'scope_granted', 'mission:route', 'test', 'duplicate-grant', '2027-01-01T00:00:23Z')")
      .run("00000000-0000-4000-8000-000000000060", sourceId);
  }, /scope transition does not change current state/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ? AND scope = 'mission:route'").get(sourceId).count, 1);
  assert.equal(db.prepare("SELECT MAX(event_sequence) AS sequence FROM agent_identity_events WHERE agent_id = ?").get(sourceId).sequence, 1);
  db.close();
});

test("SQL identity registry rejects duplicate scope revocations without changing scope history", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 2, 'scope_revoked', 'mission:route', 'test', 'first-revocation', '2027-01-01T00:00:24Z')")
    .run("00000000-0000-4000-8000-000000000061", sourceId);
  assert.throws(() => {
    db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 3, 'scope_revoked', 'mission:route', 'test', 'duplicate-revocation', '2027-01-01T00:00:25Z')")
      .run("00000000-0000-4000-8000-000000000062", sourceId);
  }, /scope transition does not change current state/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ? AND scope = 'mission:route'").get(sourceId).count, 2);
  assert.equal(db.prepare("SELECT MAX(event_sequence) AS sequence FROM agent_identity_events WHERE agent_id = ?").get(sourceId).sequence, 2);
  db.close();
});

test("SQL identity registry permits genuine scope grant and revocation transitions", () => {
  const db = setup();
  db.prepare("INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, 2, 'scope_revoked', 'mission:route', 'test', 'revoke-scope', '2027-01-01T00:00:26Z'), (?, ?, 3, 'scope_granted', 'mission:route', 'test', 'restore-scope', '2027-01-01T00:00:27Z')")
    .run("00000000-0000-4000-8000-000000000063", sourceId, "00000000-0000-4000-8000-000000000064", sourceId);
  assert.equal(db.prepare("SELECT event_type FROM agent_identity_events WHERE agent_id = ? AND scope = 'mission:route' ORDER BY event_sequence DESC LIMIT 1").get(sourceId).event_type, "scope_granted");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ? AND scope = 'mission:route'").get(sourceId).count, 3);
  db.close();
});


test("SQL identity registry rejects malformed credential registration timestamps", () => {
  const db = setup();
  const invalidTimestamps = [
    "2027-02-30T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z",
    "2027-01-01T10:00:60Z",
    "2027-01-01T10:00:00.1234Z",
    "not-a-timestamp"
  ];
  for (const [index, registeredAt] of invalidTimestamps.entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, ?, 'test')"
      ).run("qa-key-invalid-time-" + index, sourceId, String(index + 1).repeat(64), registeredAt);
    }, /credential registration provenance is invalid/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_credentials WHERE agent_id = ?").get(sourceId).count,
    1
  );
  db.close();
});

test("SQL identity registry rejects whitespace-only credential registrars", () => {
  const db = setup();
  for (const [index, registeredBy] of ["", "   ", "\t\n"].entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, '2027-01-01T00:00:00Z', ?)"
      ).run("qa-key-invalid-registrar-" + index, sourceId, String(index + 1).repeat(64), registeredBy);
    }, /credential registration provenance is invalid|CHECK constraint failed/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_credentials WHERE agent_id = ?").get(sourceId).count,
    1
  );
  db.close();
});

test("SQL identity registry permits canonical credential registration timestamps", () => {
  const db = setup();
  const validTimestamps = [
    "2027-01-01T00:00:00Z",
    "2028-02-29T10:01:00.1Z",
    "2028-02-29T10:01:00.12Z",
    "2028-02-29T10:01:00.123Z"
  ];
  for (const [index, registeredAt] of validTimestamps.entries()) {
    assert.doesNotThrow(() => {
      db.prepare(
        "INSERT INTO agent_identity_credentials (credential_key_id, agent_id, algorithm, public_key_fingerprint, registered_at, registered_by) VALUES (?, ?, 'RS256', ?, ?, 'central_intelligence')"
      ).run("qa-key-valid-time-" + index, sourceId, String(index + 1).repeat(64), registeredAt);
    });
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_credentials WHERE agent_id = ?").get(sourceId).count,
    5
  );
  db.close();
});


test("SQL identity registry rejects malformed identity creation timestamps", () => {
  const db = setup();
  const invalidTimestamps = [
    "2027-02-30T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z",
    "2027-01-01T10:00:60Z",
    "2027-01-01T10:00:00.1234Z",
    "not-a-timestamp"
  ];
  for (const [index, createdAt] of invalidTimestamps.entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, 'qa_test_agent', ?, 'test')"
      ).run("vcs-agent-invalid-created-at-" + index, createdAt);    }, /agent identity creation provenance is invalid/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry WHERE agent_id LIKE 'vcs-agent-invalid-created-at-%'").get().count,
    0
  );
  db.close();
});

test("SQL identity registry rejects whitespace-only identity creators", () => {
  const db = setup();
  for (const [index, createdBy] of ["", "   ", "\t\n"].entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, 'qa_test_agent', '2027-01-01T00:00:00Z', ?)"
      ).run("vcs-agent-invalid-created-by-" + index, createdBy);
    }, /agent identity creation provenance is invalid|CHECK constraint failed/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry WHERE agent_id LIKE 'vcs-agent-invalid-created-by-%'").get().count,
    0
  );
  db.close();
});

test("SQL identity registry permits canonical identity creation provenance", () => {
  const db = setup();
  const validTimestamps = [
    "2027-01-01T00:00:00Z",
    "2028-02-29T10:01:00.1Z",
    "2028-02-29T10:01:00.12Z",
    "2028-02-29T10:01:00.123Z"
  ];
  for (const [index, createdAt] of validTimestamps.entries()) {
    assert.doesNotThrow(() => {
      db.prepare(
        "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, 'qa_test_agent', ?, 'central_intelligence')"
      ).run("vcs-agent-valid-created-at-" + index, createdAt);
    });
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry WHERE agent_id LIKE 'vcs-agent-valid-created-at-%'").get().count,
    4
  );
  db.close();
});


test("SQL identity registry rejects malformed identity event timestamps", () => {
  const db = setup();
  const invalidTimestamps = [
    "2027-02-30T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z",
    "2027-01-01T10:00:60Z",
    "2027-01-01T10:00:00.1234Z",
    "not-a-timestamp"
  ];
  for (const [index, createdAt] of invalidTimestamps.entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, 2, 'status_changed', 'disabled', 'test', 'invalid-event-time', ?)"
      ).run("00000000-0000-4000-8000-" + String(index + 100).padStart(12, "0"), sourceId, createdAt);
    }, /agent identity event timestamp is invalid/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count,
    1
  );
  db.close();
});

test("SQL identity registry permits canonical identity event timestamps", () => {
  const db = setup();
  const validTimestamps = [
    "2027-01-01T00:00:00Z",
    "2028-02-29T10:01:00.1Z",
    "2028-02-29T10:01:00.12Z",
    "2028-02-29T10:01:00.123Z"
  ];
  for (const [index, createdAt] of validTimestamps.entries()) {
    assert.doesNotThrow(() => {
      db.prepare(
        "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, status, actor, reason_code, created_at) VALUES (?, ?, ?, 'status_changed', ?, 'central_intelligence', 'verified-event-time', ?)"
      ).run("00000000-0000-4000-8000-" + String(index + 200).padStart(12, "0"), sourceId, index + 2, index % 2 === 0 ? "disabled" : "active", createdAt);
    });
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events WHERE agent_id = ?").get(sourceId).count,
    5
  );
  db.close();
});

test("SQL mission envelope registry rejects malformed mission event timestamps", () => {
  const invalidTimestamps = [
    "2027-02-30T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z",
    "2027-01-01T10:00:60Z",
    "2027-01-01T10:00:00.1234Z",
    "not-a-timestamp"
  ];
  for (const [index, createdAt] of invalidTimestamps.entries()) {
    const db = setup();
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', 'invalid-event-time', ?)"
      ).run("00000000-0000-4000-8000-" + String(index + 300).padStart(12, "0"), missionId, createdAt);
    }, /mission envelope event timestamp is invalid/);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
      4
    );
    db.close();
  }
});

test("SQL mission envelope registry permits canonical mission event timestamps", () => {
  const db = setup();
  const validTimestamps = [
    "2027-01-01T00:00:00Z",
    "2028-02-29T10:01:00.1Z",
    "2028-02-29T10:01:00.12Z",
    "2028-02-29T10:01:00.123Z"
  ];
  for (const [index, createdAt] of validTimestamps.entries()) {
    const isolatedDb = index === 0 ? db : setup();
    assert.doesNotThrow(() => {
      isolatedDb.prepare(
        "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', 'verified-event-time', ?)"
      ).run("00000000-0000-4000-8000-" + String(index + 400).padStart(12, "0"), missionId, createdAt);
    });
    assert.equal(
      isolatedDb.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
      5
    );
    if (index !== 0) isolatedDb.close();
  }
  db.close();
});

test("SQL mission envelope registry rejects malformed creation timestamps", () => {
  const invalidTimestamps = [
    "2027-02-30T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z",
    "2027-01-01T10:00:60Z",
    "2027-01-01T10:00:00.1234Z",
    "not-a-timestamp"
  ];
  for (const [index, createdAt] of invalidTimestamps.entries()) {
    const db = setup();
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, ?, 'central_intelligence')"
      ).run("mission-invalid-created-at-" + index, "root-invalid-" + index, Date.now() + 60_000, createdAt);
    }, /mission envelope creation provenance is invalid/);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelopes WHERE mission_id LIKE 'mission-invalid-created-at-%'").get().count,
      0
    );
    db.close();
  }
});

test("SQL mission envelope registry rejects whitespace-only creators", () => {
  const db = setup();
  for (const [index, createdBy] of ["", "   ", "\t\n"].entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, '2027-01-01T00:00:00Z', ?)"
      ).run("mission-invalid-created-by-" + index, "root-invalid-by-" + index, Date.now() + 60_000, createdBy);
    }, /mission envelope creation provenance is invalid|CHECK constraint failed/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelopes WHERE mission_id LIKE 'mission-invalid-created-by-%'").get().count,
    0
  );
  db.close();
});

test("SQL mission envelope registry permits canonical creation provenance", () => {
  const db = setup();
  const validTimestamps = [
    "2027-01-01T00:00:00Z",
    "2028-02-29T10:01:00.1Z",
    "2028-02-29T10:01:00.12Z",
    "2028-02-29T10:01:00.123Z"
  ];
  for (const [index, createdAt] of validTimestamps.entries()) {
    assert.doesNotThrow(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, ?, 'central_intelligence')"
      ).run("mission-valid-created-at-" + index, "root-valid-" + index, Date.now() + 60_000, createdAt);
    });
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelopes WHERE mission_id LIKE 'mission-valid-created-at-%'").get().count,
    4
  );
  db.close();
});


test("SQL mission envelope registry rejects whitespace-only event attribution", () => {
  const db = setup();
  const invalidValues = ["", "   ", "\t\n"];
  for (const [index, value] of invalidValues.entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', ?, 'valid-reason', '2027-01-01T00:00:01Z')"
      ).run("00000000-0000-4000-8000-" + String(index + 500).padStart(12, "0"), missionId, value);
    }, /mission envelope event actor and reason code must be nonblank/);
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', ?, '2027-01-01T00:00:01Z')"
      ).run("00000000-0000-4000-8000-" + String(index + 510).padStart(12, "0"), missionId, value);
    }, /mission envelope event actor and reason code must be nonblank/);
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
    4
  );
  db.close();
});

test("SQL mission envelope registry permits meaningful event attribution", () => {
  const db = setup();
  assert.doesNotThrow(() => {
    db.prepare(
      "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', 'mission-finished', '2027-01-01T00:00:01Z')"
    ).run("00000000-0000-4000-8000-000000000520", missionId);
  });
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
    5
  );
  db.close();
});


test("SQL mission envelope registry rejects NULL event identifiers", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare(
      "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', 'missing-event-id', '2027-01-01T00:00:01Z')"
    ).run(null, missionId);
  }, /mission envelope event ID is required/);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
    4
  );
  db.close();
});

test("SQL mission envelope registry rejects noncanonical event identifiers", () => {
  const db = setup();
  const invalidIds = [
    "not-a-uuid",
    "00000000-0000-0000-8000-000000000501",
    "00000000-0000-4000-7000-000000000502",
    "00000000-0000-4000-8000-00000000050G",
    "00000000-0000-4000-8000-00000000050A",
    "00000000-0000-4000-8000-000000000503-extra",
    "a0000000-0000-4000-8000-000000000504".toUpperCase()
  ];
  for (const [index, eventId] of invalidIds.entries()) {
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', 'invalid-event-id', '2027-01-01T00:00:01Z')"
      ).run(eventId, missionId);
    }, /mission envelope event ID is not a canonical UUID/);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
      4
    );
  }
  db.close();
});

test("SQL mission envelope registry permits canonical event identifiers", () => {
  const db = setup();
  assert.doesNotThrow(() => {
    db.prepare(
      "INSERT INTO agent_mission_envelope_events (event_id, mission_id, event_sequence, event_type, actor, reason_code, created_at) VALUES (?, ?, 5, 'mission_completed', 'central_intelligence', 'valid-event-id', '2027-01-01T00:00:01Z')"
    ).run("00000000-0000-4000-8000-000000000599", missionId);
  });
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelope_events WHERE mission_id = ?").get(missionId).count,
    5
  );
  db.close();
});

test("SQL mission envelope registry rejects NULL mission identifiers", () => {
  const db = setup();
  assert.throws(() => {
    db.prepare(
      "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (NULL, ?, ?, ?, ?)"
    ).run("root-null-mission-id", Date.now() + 60_000, "2027-01-01T00:00:00Z", "test");
  }, /mission envelope ID is required/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelopes").get().count, 1);
  db.close();
});


test("SQL mission route journal rejects NULL route identifiers", () => {
  const db = setup();
  assert.throws(() => insertRoute(db, { routeId: null }), /mission route ID is required/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 0);
  db.close();
});


test("SQL mission route journal rejects noncanonical route identifiers", () => {
  const db = setup();
  const invalidIds = [
    "not-a-uuid",
    "00000000-0000-0000-8000-000000000601",
    "00000000-0000-4000-7000-000000000602",
    "00000000-0000-4000-8000-00000000060G",
    "00000000-0000-4000-8000-00000000060A",
    "00000000-0000-4000-8000-000000000603-extra",
    "a0000000-0000-4000-8000-000000000604".toUpperCase()
  ];
  for (const routeId of invalidIds) {
    assert.throws(() => insertRoute(db, { routeId }), /mission route ID is not a canonical UUID/);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count,
      0
    );
  }
  db.close();
});

test("SQL mission route journal permits canonical route identifiers", () => {
  const db = setup();
  assert.doesNotThrow(() => insertRoute(db, {
    routeId: "a0000000-0000-4000-8000-000000000605"
  }));
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count,
    1
  );
  db.close();
});


test("SQL mission route journal rejects malformed creation timestamps", () => {
  const invalidTimestamps = [
    "2027-02-30T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z",
    "2027-01-01T10:00:60Z",
    "2027-01-01T10:00:00.1234Z",
    "2027-01-01T00:00:00+00:00",
    "not-a-timestamp"
  ];
  for (const [index, createdAt] of invalidTimestamps.entries()) {
    const db = setup();
    assert.throws(() => insertRoute(db, { createdAt }), /mission route creation timestamp is invalid/);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 0);
    db.close();
  }
});

test("SQL mission route journal permits canonical UTC creation timestamps", () => {
  const validTimestamps = [
    "2027-01-01T00:00:00Z",
    "2028-02-29T10:01:00.1Z",
    "2028-02-29T10:01:00.12Z",
    "2028-02-29T10:01:00.123Z"
  ];
  for (const [index, createdAt] of validTimestamps.entries()) {
    const db = setup();
    assert.doesNotThrow(() => insertRoute(db, { createdAt }));
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count, 1);
    db.close();
  }
});


test("SQL mission route journal rejects blank task, finding, and idempotency references", () => {
  const invalidReferences = [
    { field: "taskId", value: "   " },
    { field: "findingId", value: "\t\n" },
    { field: "key", value: " \t " }
  ];
  for (const { field, value } of invalidReferences) {
    const db = setup();
    assert.throws(
      () => insertRoute(db, { [field]: value }),
      /mission route reference fields must be nonblank/
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count,
      0
    );
    db.close();
  }
});


test("SQL mission envelope registry rejects blank mission and root mission references", () => {
  const invalidReferences = [
    { missionId: "   ", rootMissionId: "root-valid-reference" },
    { missionId: "mission-valid-reference", rootMissionId: "\t\n" }
  ];
  for (const { missionId: invalidMissionId, rootMissionId } of invalidReferences) {
    const db = setup();
    assert.throws(() => {
      db.prepare(
        "INSERT INTO agent_mission_envelopes (mission_id, root_mission_id, expires_at, created_at, created_by) VALUES (?, ?, ?, '2027-01-01T00:00:00Z', 'central_intelligence')"
      ).run(invalidMissionId, rootMissionId, Date.now() + 60_000);
    }, /mission envelope reference fields must be nonblank/);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_envelopes").get().count,
      1
    );
    db.close();
  }
});


test("SQL mission route journal rejects blank optional parent and reviewer references", () => {
  const invalidReferences = [
    { parentTaskId: " \\t\\n", reviewedAgentId: null },
    { parentTaskId: null, reviewedAgentId: " \\t\\n" }
  ];
  for (const references of invalidReferences) {
    const db = setup();
    assert.throws(
      () => insertRoute(db, references),
      /mission route optional reference fields must be nonblank/
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count,
      0
    );
    db.close();
  }
});

test("SQL mission route journal permits NULL optional parent and reviewer references", () => {
  const db = setup();
  assert.doesNotThrow(() => insertRoute(db, {
    parentTaskId: null,
    reviewedAgentId: null
  }));
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM agent_mission_route_journal").get().count,
    1
  );
  db.close();
});
