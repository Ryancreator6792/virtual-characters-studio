import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0047_agent_identity_scope_transition_changes_state.sql",
  "migrations/0048_agent_identity_scope_format.sql"
];

function setup() {
  const db = new DatabaseSync(":memory:");
  for (const path of migrations) db.exec(readFileSync(path, "utf8"));
  db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, ?, ?, ?)"
  ).run("vcs-agent-scope-test", "qa_test_agent", "2027-01-01T00:00:00Z", "test");
  return db;
}

function insertScopeEvent(db, sequence, eventType, scope, eventId) {
  db.prepare(
    "INSERT INTO agent_identity_events (event_id, agent_id, event_sequence, event_type, scope, actor, reason_code, created_at) VALUES (?, ?, ?, ?, ?, 'test-fixture', 'scope-format-test', ?)"
  ).run(eventId, "vcs-agent-scope-test", sequence, eventType, scope, `2027-01-01T00:00:${String(sequence).padStart(2, "0")}Z`);
}

test("SQL identity registry accepts contract-compliant scope identifiers", () => {
  const db = setup();
  for (const [index, scope] of ["mission:route", "task:fix", "a", "media:lip_sync-v2"].entries()) {
    assert.doesNotThrow(() => insertScopeEvent(
      db, index + 1, "scope_granted", scope,
      `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
    ));
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events").get().count, 4);
  db.close();
});

test("SQL identity registry rejects blank, malformed, or unsupported scope identifiers", () => {
  const db = setup();
  const invalidScopes = [
    "",
    "   ",
    " mission:route",
    "Mission:route",
    "2mission:route",
    "mission/route",
    "mission:route ",
    "mission:\\troute",
    "x".repeat(129)
  ];
  for (const [index, scope] of invalidScopes.entries()) {
    assert.throws(() => insertScopeEvent(
      db, index + 1, "scope_granted", scope,
      `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`
    ), /scope format is invalid/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events").get().count, 0);
  db.close();
});

test("SQL identity registry applies scope format validation to grants and revocations", () => {
  const db = setup();
  assert.doesNotThrow(() => insertScopeEvent(
    db, 1, "scope_granted", "mission:route",
    "00000000-0000-4000-8000-000000000021"
  ));
  assert.throws(() => insertScopeEvent(
    db, 2, "scope_revoked", "mission/route",
    "00000000-0000-4000-8000-000000000022"
  ), /scope format is invalid/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_events").get().count, 1);
  db.close();
});
