import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0050_agent_identity_initial_role_format.sql"
];

function setup() {
  const db = new DatabaseSync(":memory:");
  for (const path of migrations) db.exec(readFileSync(path, "utf8"));
  return db;
}

function insertIdentity(db, roleId, agentId = "vcs-agent-role-test") {
  db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, ?, ?, ?)"
  ).run(agentId, roleId, "2027-01-01T00:00:00Z", "test");
}

test("SQL identity registry accepts canonical initial role identifiers", () => {
  const db = setup();
  for (const [index, roleId] of ["senior_engineering_agent", "qa_agent_v2", "a1"].entries()) {
    assert.doesNotThrow(() => insertIdentity(
      db, roleId, `vcs-agent-role-test-${index}`
    ));
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry").get().count, 3);
  db.close();
});

test("SQL identity registry rejects malformed initial role identifiers", () => {
  const db = setup();
  const invalidRoles = [
    "",
    "a",
    "_senior_agent",
    "2senior_agent",
    "Senior_engineering_agent",
    "senior-agent",
    "senior/agent",
    "senior_agent ",
    "x".repeat(97)
  ];
  for (const [index, roleId] of invalidRoles.entries()) {
    assert.throws(() => insertIdentity(
      db, roleId, `vcs-agent-invalid-role-${index}`
    ), /initial role format is invalid/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry").get().count, 0);
  db.close();
});
