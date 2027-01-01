import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0047_agent_identity_scope_transition_changes_state.sql",
  "migrations/0048_agent_identity_scope_format.sql",
  "migrations/0049_agent_identity_role_format.sql"
];

function setup() {
  const db = new DatabaseSync(":memory:");
  for (const path of migrations) db.exec(readFileSync(path, "utf8"));
  db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, ?, ?, ?)"
  ).run("vcs-agent-role-test", "qa_test_agent", "2027-01-01T00:00:00Z", "test");
  return db;
}

function insertRoleEvent(db, roleId, eventId = "00000000-0000-4000-8000-000000000001") {
  db.prepare(
    "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, role_id, role_binding_version, actor, reason_code, created_at) VALUES (?, 'vcs-agent-role-test', 1, 'role_bound', ?, 2, 'test-fixture', 'role-format-test', '2027-01-01T00:00:01Z')"
  ).run(eventId, roleId);
}

test("SQL identity registry accepts contract-compliant role identifiers", () => {
  for (const [index, roleId] of ["senior_engineering_agent", "qa_agent_v2", "a1"].entries()) {
    const db = setup();
    assert.doesNotThrow(() => insertRoleEvent(
      db, roleId, `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
    ));
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events").get().count, 1);
    db.close();
  }
});

test("SQL identity registry rejects malformed or unsupported role identifiers", () => {
  const db = setup();
  const invalidRoles = [
    "",
    "a",
    " Senior_engineering_agent",
    "Senior_engineering_agent",
    "2senior_agent",
    "senior-agent",
    "senior/agent",
    "senior_agent ",
    "x".repeat(97)
  ];
  for (const [index, roleId] of invalidRoles.entries()) {
    assert.throws(() => insertRoleEvent(
      db, roleId, `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`
    ), /role format is invalid/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events").get().count, 0);
  db.close();
});
