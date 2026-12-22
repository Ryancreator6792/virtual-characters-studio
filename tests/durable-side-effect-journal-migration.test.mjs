import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'queued'
    );
    INSERT INTO agent_tasks (id, status) VALUES
      (101, 'queued'), (102, 'processing'), (103, 'completed'), (104, 'failed');
  `);
  db.exec(migration);
  return db;
}

function insertEffect(db, overrides = {}) {
  const values = {
    taskId: 102,
    key: "chapter:1:image",
    type: "image.generate",
    fingerprint: "a".repeat(64),
    generation: 2,
    state: "prepared",
    createdAt: "2026-12-21T18:00:00.000Z",
    ...overrides
  };
  return db.prepare(`
    INSERT INTO agent_task_effects (
      task_id, operation_key, operation_type, request_fingerprint,
      attempt_generation, last_lease_generation, state, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(values.taskId, values.key, values.type, values.fingerprint,
    values.generation, values.generation, values.state, values.createdAt, values.createdAt);
}

test("Migration 0008 creates the effect journal schema and preserves legacy tasks", () => {
  const db = database();
  const tasks = db.prepare("SELECT id, status FROM agent_tasks ORDER BY id").all()
    .map(({ id, status }) => ({ id, status }));
  assert.deepEqual(tasks, [
    { id: 101, status: "queued" },
    { id: 102, status: "processing" },
    { id: 103, status: "completed" },
    { id: 104, status: "failed" }
  ]);
  const objects = db.prepare(`
    SELECT name FROM sqlite_schema
    WHERE name IN (
      'agent_task_effects', 'agent_task_effect_events',
      'idx_agent_task_effects_task_state',
      'idx_agent_task_effect_events_task_created',
      'agent_task_effects_identity_immutable',
      'agent_task_effects_valid_transition',
      'agent_task_effects_append_insert_event',
      'agent_task_effects_append_transition_event',
      'agent_task_effect_events_block_update',
      'agent_task_effect_events_block_delete'
    )
  `).all().map(row => row.name).sort();
  assert.equal(objects.length, 10);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("operation key is unique per task and request fingerprint is validated", () => {
  const db = database();
  insertEffect(db);
  assert.throws(() => insertEffect(db), /UNIQUE constraint failed/);
  assert.throws(() => insertEffect(db, { key: "bad-hash", fingerprint: "not-a-hash" }), /CHECK constraint failed/);
  insertEffect(db, { taskId: 103, key: "chapter:1:image" });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_task_effects").get().count, 2);
  db.close();
});

test("state transitions are constrained and each transition appends an immutable event", () => {
  const db = database();
  insertEffect(db);
  const id = db.prepare("SELECT id FROM agent_task_effects").get().id;
  const update = db.prepare("UPDATE agent_task_effects SET state = ?, updated_at = ? WHERE id = ?");
  update.run("dispatching", "2026-12-21T18:01:00.000Z", id);
  update.run("unknown", "2026-12-21T18:02:00.000Z", id);
  update.run("reconciled_not_applied", "2026-12-21T18:03:00.000Z", id);
  assert.throws(() => update.run("dispatching", "2026-12-21T18:04:00.000Z", id), /Invalid agent task effect state transition/);
  const events = db.prepare(`
    SELECT from_state, to_state FROM agent_task_effect_events
    WHERE effect_id = ? ORDER BY rowid
  `).all(id).map(({ from_state, to_state }) => ({ from_state, to_state }));
  assert.deepEqual(events, [
    { from_state: null, to_state: "prepared" },
    { from_state: "prepared", to_state: "dispatching" },
    { from_state: "dispatching", to_state: "unknown" },
    { from_state: "unknown", to_state: "reconciled_not_applied" }
  ]);
  db.close();
});

test("effect identity and audit events cannot be rewritten or deleted", () => {
  const db = database();
  insertEffect(db);
  const id = db.prepare("SELECT id FROM agent_task_effects").get().id;
  const eventId = db.prepare("SELECT event_id FROM agent_task_effect_events").get().event_id;
  assert.throws(() => db.prepare("UPDATE agent_task_effects SET operation_key = 'rewritten' WHERE id = ?").run(id), /identity is immutable/);
  assert.throws(() => db.prepare("UPDATE agent_task_effect_events SET event_type = 'rewritten' WHERE event_id = ?").run(eventId), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM agent_task_effect_events WHERE event_id = ?").run(eventId), /append-only/);
  db.close();
});

test("effect records require a real parent task and valid state", () => {
  const db = database();
  assert.throws(() => insertEffect(db, { taskId: 999 }), /FOREIGN KEY constraint failed/);
  assert.throws(() => insertEffect(db, { state: "retrying" }), /CHECK constraint failed/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_task_effects").get().count, 0);
  db.close();
});
