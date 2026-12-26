import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");
const legacyFixture = fs.readFileSync(new URL("./fixtures/durable-task-stage-a1-legacy-baseline.sql", import.meta.url), "utf8");
const legacyColumns = [
  "id", "project_id", "character_id", "content_id", "agent_role",
  "task_type", "input_data", "output_data", "status", "priority",
  "attempts", "error_message", "created_at", "started_at", "completed_at"
];

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(legacyFixture);
  return db;
}

test("migration preserves the canonical legacy fixture rows and statuses without scheduling retries", () => {
  const db = fixture();
  const projection = legacyColumns.join(", ");
  const before = db.prepare("SELECT " + projection + " FROM agent_tasks ORDER BY id").all();
  const relatedBefore = {
    projects: db.prepare("SELECT * FROM projects ORDER BY id").all(),
    characters: db.prepare("SELECT * FROM characters ORDER BY id").all(),
    content: db.prepare("SELECT * FROM content ORDER BY id").all()
  };

  db.exec(migration);

  const after = db.prepare("SELECT " + projection + " FROM agent_tasks ORDER BY id").all();
  assert.deepEqual(after, before, "Migration must preserve every legacy task value");
  assert.deepEqual(db.prepare("SELECT * FROM projects ORDER BY id").all(), relatedBefore.projects);
  assert.deepEqual(db.prepare("SELECT * FROM characters ORDER BY id").all(), relatedBefore.characters);
  assert.deepEqual(db.prepare("SELECT * FROM content ORDER BY id").all(), relatedBefore.content);

  const recovery = db.prepare(
    "SELECT id, recovery_state, lease_generation, idempotency_key, next_attempt_at FROM agent_tasks ORDER BY id"
  ).all();
  assert.deepEqual(recovery.map(row => ({ ...row })), [101, 102, 103, 104].map(id => ({
    id, recovery_state: "legacy", lease_generation: 0, idempotency_key: null, next_attempt_at: null
  })));
  assert.deepEqual(after.map(row => row.status), ["queued", "processing", "completed", "failed"]);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("migration leaves the existing historical migration ledger unchanged", () => {
  const db = fixture();
  db.exec(`
    CREATE TABLE d1_migrations (
      name TEXT PRIMARY KEY NOT NULL,
      applied_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  const historicalNames = [
    "0001_initial_schema.sql",
    "0002_character_profiles.sql",
    "0003_ai_budget_reservations.sql",
    "0004_image_jobs.sql",
    "0005_owner_companion_permissions.sql"
  ];
  const insert = db.prepare("INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)");
  historicalNames.forEach((name, index) => insert.run(name, 1000 + index));
  const before = db.prepare("SELECT name, applied_at FROM d1_migrations ORDER BY name").all();

  db.exec(migration);

  assert.deepEqual(
    db.prepare("SELECT name, applied_at FROM d1_migrations ORDER BY name").all(),
    before,
    "Migration 0006 SQL must not rewrite or replay historical ledger entries"
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM d1_migrations WHERE name = ?").get("0006_durable_agent_task_recovery.sql").count,
    0,
    "The migration SQL file itself must not write Wrangler's migration ledger"
  );
  db.close();
});

test("idempotency scope/key uniqueness allows legacy nulls and isolates scopes", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare("UPDATE agent_tasks SET idempotency_scope = ?, idempotency_key = ?, request_fingerprint = ? WHERE id = ?")
    .run("project:7", "request-1", "sha256:a", 101);
  db.prepare("UPDATE agent_tasks SET idempotency_scope = ?, idempotency_key = ?, request_fingerprint = ? WHERE id = ?")
    .run("project:8", "request-1", "sha256:a", 102);
  assert.throws(() => db.prepare("UPDATE agent_tasks SET idempotency_scope = ?, idempotency_key = ? WHERE id = ?")
    .run("project:7", "request-1", 103), /UNIQUE constraint failed/);
  db.close();
});

test("event journal is append-only and references an existing task", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare(`INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation, details_json)
    VALUES (?, ?, ?, ?, ?)`).run("evt-00000000000001", 101, "accepted", 0, '{"source":"test"}');
  assert.throws(() => db.prepare("UPDATE agent_task_events SET event_type = 'changed' WHERE event_id = ?").run("evt-00000000000001"), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM agent_task_events WHERE event_id = ?").run("evt-00000000000001"), /append-only/);
  assert.throws(() => db.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, ?, ?)").run("evt-00000000000002", 999, "accepted"), /FOREIGN KEY constraint failed/);
  db.close();
});

test("outbox deduplicates dispatch identity and only accepts known delivery states", () => {
  const db = fixture();
  db.exec(migration);
  db.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, ?, ?)").run("evt-00000000000003", 101, "task_ready");
  const insert = db.prepare(`INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json)
    VALUES (?, ?, ?, ?, ?)`);
  insert.run("evt-00000000000003", 101, "task:101:ready:v1", "task_ready", '{"taskId":101}');
  assert.throws(() => insert.run("evt-00000000000004", 101, "task:101:ready:v1", "task_ready", '{"taskId":101}'), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("UPDATE agent_task_outbox SET delivery_state = 'unknown' WHERE event_id = ?").run("evt-00000000000003"), /CHECK constraint failed/);
  db.prepare("UPDATE agent_task_outbox SET delivery_state = 'delivered', delivered_at = CURRENT_TIMESTAMP WHERE event_id = ?").run("evt-00000000000003");
  assert.equal(db.prepare("SELECT delivery_state FROM agent_task_outbox WHERE event_id = ?").get("evt-00000000000003").delivery_state, "delivered");
  db.close();
});
