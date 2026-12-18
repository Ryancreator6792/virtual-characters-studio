import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
    CREATE TABLE characters (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, name TEXT NOT NULL);
    CREATE TABLE content (id INTEGER PRIMARY KEY AUTOINCREMENT, character_id INTEGER NOT NULL, content_type TEXT NOT NULL);
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      character_id INTEGER,
      content_id INTEGER,
      agent_role TEXT NOT NULL,
      task_type TEXT NOT NULL,
      input_data TEXT,
      output_data TEXT,
      status TEXT DEFAULT 'queued',
      priority INTEGER DEFAULT 5,
      attempts INTEGER DEFAULT 0,
      error_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      started_at DATETIME,
      completed_at DATETIME,
      FOREIGN KEY (project_id) REFERENCES projects(id),
      FOREIGN KEY (character_id) REFERENCES characters(id),
      FOREIGN KEY (content_id) REFERENCES content(id)
    );
  `);
  const insert = db.prepare(`INSERT INTO agent_tasks
    (agent_role, task_type, input_data, output_data, status, priority, attempts, error_message, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insert.run("scriptwriter", "write_script", '{"prompt":"queued"}', null, "queued", 5, 0, null, "2026-12-01 00:00:00", null, null);
  insert.run("scriptwriter", "write_script", '{"prompt":"processing"}', null, "processing", 5, 1, null, "2026-12-01 00:01:00", "2026-12-01 00:02:00", null);
  insert.run("scriptwriter", "write_script", '{"prompt":"completed"}', '{"ok":true}', "completed", 5, 1, null, "2026-12-01 00:03:00", "2026-12-01 00:04:00", "2026-12-01 00:05:00");
  insert.run("scriptwriter", "write_script", '{"prompt":"failed"}', null, "failed", 5, 2, "legacy failure", "2026-12-01 00:06:00", "2026-12-01 00:07:00", "2026-12-01 00:08:00");
  return db;
}

test("migration preserves legacy task rows and statuses without scheduling retries", () => {
  const db = fixture();
  const before = db.prepare("SELECT * FROM agent_tasks ORDER BY id").all();
  db.exec(migration);
  const after = db.prepare("SELECT * FROM agent_tasks ORDER BY id").all();
  assert.equal(after.length, before.length);
  for (let i = 0; i < before.length; i += 1) {
    for (const [key, value] of Object.entries(before[i])) {
      assert.equal(after[i][key], value, `${key} changed for legacy task ${i + 1}`);
    }
    assert.equal(after[i].recovery_state, "legacy");
    assert.equal(after[i].lease_generation, 0);
    assert.equal(after[i].idempotency_key, null);
    assert.equal(after[i].next_attempt_at, null);
  }
  assert.deepEqual(after.map(row => row.status), ["queued", "processing", "completed", "failed"]);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("idempotency scope/key uniqueness allows legacy nulls and isolates scopes", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare("UPDATE agent_tasks SET idempotency_scope = ?, idempotency_key = ?, request_fingerprint = ? WHERE id = ?")
    .run("project:7", "request-1", "sha256:a", 1);
  db.prepare("UPDATE agent_tasks SET idempotency_scope = ?, idempotency_key = ?, request_fingerprint = ? WHERE id = ?")
    .run("project:8", "request-1", "sha256:a", 2);
  assert.throws(() => db.prepare("UPDATE agent_tasks SET idempotency_scope = ?, idempotency_key = ? WHERE id = ?")
    .run("project:7", "request-1", 3), /UNIQUE constraint failed/);
  db.close();
});

test("event journal is append-only and references an existing task", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare(`INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation, details_json)
    VALUES (?, ?, ?, ?, ?)`).run("evt-00000000000001", 1, "accepted", 0, '{"source":"test"}');
  assert.throws(() => db.prepare("UPDATE agent_task_events SET event_type = 'changed' WHERE event_id = ?").run("evt-00000000000001"), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM agent_task_events WHERE event_id = ?").run("evt-00000000000001"), /append-only/);
  assert.throws(() => db.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, ?, ?)").run("evt-00000000000002", 999, "accepted"), /FOREIGN KEY constraint failed/);
  db.close();
});

test("outbox deduplicates dispatch identity and only accepts known delivery states", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, ?, ?)").run("evt-00000000000003", 1, "task_ready");
  const insert = db.prepare(`INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json)
    VALUES (?, ?, ?, ?, ?)`);
  insert.run("evt-00000000000003", 1, "task:1:ready:v1", "task_ready", '{"taskId":1}');
  assert.throws(() => insert.run("evt-00000000000004", 1, "task:1:ready:v1", "task_ready", '{"taskId":1}'), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("UPDATE agent_task_outbox SET delivery_state = 'unknown' WHERE event_id = ?").run("evt-00000000000003"), /CHECK constraint failed/);
  db.prepare("UPDATE agent_task_outbox SET delivery_state = 'delivered', delivered_at = CURRENT_TIMESTAMP WHERE event_id = ?").run("evt-00000000000003");
  assert.equal(db.prepare("SELECT delivery_state FROM agent_task_outbox WHERE event_id = ?").get("evt-00000000000003").delivery_state, "delivered");
  db.close();
});
