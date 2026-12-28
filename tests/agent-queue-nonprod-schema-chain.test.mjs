import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const baseline = await read("./../migrations/agent-queue-nonprod/0000_create_agent_task_legacy_baseline.sql");
const migration6 = await read("./../migrations/agent-queue-nonprod/0006_durable_agent_task_recovery.sql");
const migration7 = await read("./../migrations/agent-queue-nonprod/0007_durable_agent_task_queue_inbox.sql");
const migration8 = await read("./../migrations/agent-queue-nonprod/0008_monotonic_queue_inbox_heartbeats.sql");
const canonical6 = await read("./../migrations/0006_durable_agent_task_recovery.sql");
const canonical7 = await read("./../migrations/0007_durable_agent_task_queue_inbox.sql");
const canonical19 = await read("./../migrations/0019_monotonic_queue_inbox_heartbeats.sql");

test("Nonprod schema migration copies remain byte-identical to canonical migrations", () => {
  assert.equal(migration6, canonical6);
  assert.equal(migration7, canonical7);
  assert.equal(migration8, canonical19);
});

test("fresh isolated baseline upgrades through migrations 0006 to 0008", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(baseline);
  db.exec(migration6);
  db.exec(migration7);
  db.exec(migration8);

  const rows = db.prepare(`
    SELECT id, status, output_data, error_message, recovery_state, lease_generation,
           idempotency_key, next_attempt_at
    FROM agent_tasks ORDER BY id
  `).all();

  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => row.id), [101, 102, 103, 104]);
  assert.deepEqual(rows.map(row => row.status), ["queued", "processing", "completed", "failed"]);
  assert.deepEqual(rows.map(row => row.recovery_state), ["legacy", "legacy", "legacy", "legacy"]);
  assert.deepEqual(rows.map(row => row.lease_generation), [0, 0, 0, 0]);
  assert.deepEqual(rows.map(row => row.idempotency_key), [null, null, null, null]);
  assert.deepEqual(rows.map(row => row.next_attempt_at), [null, null, null, null]);
  assert.equal(rows[2].output_data, '{"ok":true}');
  assert.equal(rows[3].error_message, "synthetic legacy failure");

  const names = new Set(db.prepare("SELECT name FROM sqlite_schema").all().map(row => row.name));
  for (const name of [
    "agent_task_events", "agent_task_outbox", "agent_task_queue_inbox",
    "idx_agent_tasks_idempotency_scope_key", "idx_agent_tasks_recovery_due",
    "idx_agent_tasks_lease_expiry", "idx_agent_task_events_task_created",
    "idx_agent_task_events_correlation", "idx_agent_task_outbox_delivery",
    "idx_agent_task_outbox_task_created", "idx_agent_task_queue_inbox_task",
    "agent_task_events_block_update", "agent_task_events_block_delete"
  ]) assert.ok(names.has(name), `Missing schema object: ${name}`);

  const inboxColumns = new Set(db.prepare("PRAGMA table_info(agent_task_queue_inbox)").all().map(column => column.name));
  assert.ok(inboxColumns.has("heartbeat_at"));
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation) VALUES (?, ?, ?, ?)").run(
    "event-fixture-0001", 101, "fixture", 0
  );
  assert.throws(() => db.exec("UPDATE agent_task_events SET event_type = 'tampered'"),
    /append-only/);
  assert.throws(() => db.exec("DELETE FROM agent_task_events"), /append-only/);
  db.close();
});
