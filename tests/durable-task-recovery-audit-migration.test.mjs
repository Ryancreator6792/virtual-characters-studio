import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = fs.readFileSync(
  new URL("../migrations/0009_durable_task_recovery_audit.sql", import.meta.url),
  "utf8"
);

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      agent_role TEXT NOT NULL,
      status TEXT NOT NULL,
      input_data TEXT,
      output_data TEXT
    );
    INSERT INTO agent_tasks (id, agent_role, status, input_data, output_data) VALUES
      (11, 'system_observer', 'queued', '{"case":"queued"}', NULL),
      (12, 'system_observer', 'completed', '{"case":"completed"}', '{"ok":true}');
  `);
  return db;
}

const valid = {
  event_id: "0123456789abcdef0123456789abcdef",
  task_id: 11,
  agent_id: "system_observer",
  stage: "preview",
  decision: "defer",
  reason_code: "retry_not_due",
  observed_at: "2026-12-22T00:00:00.000Z"
};

test("Migration 0009 adds the audit table without changing existing task rows", () => {
  const db = fixture();
  const before = db.prepare("SELECT * FROM agent_tasks ORDER BY id").all();
  db.exec(migration);
  const after = db.prepare("SELECT * FROM agent_tasks ORDER BY id").all();
  assert.deepEqual(after, before);

  const columns = db.prepare("PRAGMA table_info(agent_task_recovery_audit)").all();
  assert.deepEqual(columns.map(column => column.name), [
    "event_id", "task_id", "agent_id", "stage", "decision",
    "reason_code", "observed_at", "created_at"
  ]);
  const indexes = db.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'agent_task_recovery_audit' AND name NOT LIKE 'sqlite_autoindex_%' ORDER BY name"
  ).all().map(row => row.name);
  assert.deepEqual(indexes, [
    "idx_agent_task_recovery_audit_created",
    "idx_agent_task_recovery_audit_task_created"
  ]);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("audit rows enforce task identity and allowed normalized fields", () => {
  const db = fixture();
  db.exec(migration);
  const insert = db.prepare(`
    INSERT INTO agent_task_recovery_audit
      (event_id, task_id, agent_id, stage, decision, reason_code, observed_at)
    VALUES
      (@event_id, @task_id, @agent_id, @stage, @decision, @reason_code, @observed_at)
  `);
  insert.run(valid);

  assert.throws(() => insert.run({ ...valid, event_id: "f".repeat(32), task_id: 999 }), /FOREIGN KEY constraint failed/);
  assert.throws(() => insert.run({ ...valid, event_id: "e".repeat(32), stage: "execute" }), /CHECK constraint failed/);
  assert.throws(() => insert.run({ ...valid, event_id: "d".repeat(32), decision: "success" }), /CHECK constraint failed/);
  assert.throws(() => insert.run({ ...valid, event_id: "c".repeat(32), reason_code: "free form secret" }), /CHECK constraint failed/);
  assert.throws(() => insert.run({ ...valid, event_id: "not-a-32-char-event-id" }), /CHECK constraint failed/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 1);
  db.close();
});

test("audit rows are append-only and task deletion is restricted", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare(`
    INSERT INTO agent_task_recovery_audit
      (event_id, task_id, agent_id, stage, decision, reason_code, observed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    valid.event_id, valid.task_id, valid.agent_id, valid.stage,
    valid.decision, valid.reason_code, valid.observed_at
  );

  assert.throws(() => db.prepare(
    "UPDATE agent_task_recovery_audit SET decision = 'skip' WHERE event_id = ?"
  ).run(valid.event_id), /append-only/);
  assert.throws(() => db.prepare(
    "DELETE FROM agent_task_recovery_audit WHERE event_id = ?"
  ).run(valid.event_id), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM agent_tasks WHERE id = ?").run(valid.task_id), /FOREIGN KEY constraint failed/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 1);
  db.close();
});
