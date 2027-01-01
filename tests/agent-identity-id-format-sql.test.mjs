import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migrations = [
  "migrations/0028_durable_agent_identity_registry.sql",
  "migrations/0051_agent_identity_id_format.sql"
];

function setup() {
  const db = new DatabaseSync(":memory:");
  for (const path of migrations) db.exec(readFileSync(path, "utf8"));
  return db;
}

function insertIdentity(db, agentId) {
  db.prepare(
    "INSERT INTO agent_identity_registry (agent_id, initial_role_id, created_at, created_by) VALUES (?, 'qa_test_agent', ?, ?)"
  ).run(agentId, "2027-01-01T00:00:00Z", "test");
}

test("SQL identity registry accepts canonical agent identifiers", () => {
  const db = setup();
  const validIds = [
    "vcs-agent-a",
    "vcs-agent-qa-01",
    "vcs-agent-9worker",
    `vcs-agent-a${"b".repeat(79)}`
  ];
  for (const agentId of validIds) {
    assert.doesNotThrow(() => insertIdentity(db, agentId));
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry").get().count, 4);
  db.close();
});

test("SQL identity registry rejects malformed agent identifiers", () => {
  const db = setup();
  const invalidIds = [
    "vcs-agent-",
    "vcs-agent--worker",
    "vcs-agent-Aworker",
    "vcs-agent-worker_name",
    "vcs-agent-worker ",
    `vcs-agent-a${"b".repeat(80)}`
  ];
  for (const agentId of invalidIds) {
    assert.throws(() => insertIdentity(db, agentId), /agent identity ID format is invalid/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_identity_registry").get().count, 0);
  db.close();
});
