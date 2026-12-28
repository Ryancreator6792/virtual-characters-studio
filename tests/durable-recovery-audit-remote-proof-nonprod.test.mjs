import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const root = "./../migrations/agent-queue-durable-recovery-audit-proof-nonprod/";
const baseline = await read(root + "0000_create_agent_task_legacy_baseline.sql");
const migration6 = await read(root + "0006_durable_agent_task_recovery.sql");
const migration7 = await read(root + "0007_durable_agent_task_queue_inbox.sql");
const migration8 = await read(root + "0008_durable_agent_task_effect_journal.sql");
const migration9 = await read(root + "0009_durable_task_recovery_audit.sql");
const migration10 = await read(root + "0010_atomic_recovery_audit_transition.sql");
const migration11 = await read(root + "0011_monotonic_queue_inbox_heartbeats.sql");
const canonical = await Promise.all([
  read("./../migrations/0006_durable_agent_task_recovery.sql"),
  read("./../migrations/0007_durable_agent_task_queue_inbox.sql"),
  read("./../migrations/0008_durable_agent_task_effect_journal.sql"),
  read("./../migrations/0009_durable_task_recovery_audit.sql"),
  read("./../migrations/0010_atomic_recovery_audit_transition.sql"),
  read("./../migrations/0019_monotonic_queue_inbox_heartbeats.sql")
]);

test("isolated proof migrations are byte-identical to canonical migrations 0006-0010", () => {
  assert.deepEqual([migration6, migration7, migration8, migration9, migration10, migration11], canonical);
});

test("fresh isolated D1 baseline upgrades through migrations 0006-0010", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(baseline);
  db.exec(migration6);
  db.exec(migration7);
  db.exec(migration8);
  db.exec(migration9);
  db.exec(migration10);
  db.exec(migration11);

  const rows = db.prepare(`
    SELECT id, status, output_data, error_message, recovery_state, lease_generation,
           idempotency_key, next_attempt_at, recovery_transition_id
    FROM agent_tasks ORDER BY id
  `).all();
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => row.id), [101, 102, 103, 104]);
  assert.deepEqual(rows.map(row => row.status), ["queued", "processing", "completed", "failed"]);
  assert.deepEqual(rows.map(row => row.recovery_state), ["legacy", "legacy", "legacy", "legacy"]);
  assert.deepEqual(rows.map(row => row.lease_generation), [0, 0, 0, 0]);
  assert.deepEqual(rows.map(row => row.idempotency_key), [null, null, null, null]);
  assert.deepEqual(rows.map(row => row.next_attempt_at), [null, null, null, null]);
  assert.deepEqual(rows.map(row => row.recovery_transition_id), [null, null, null, null]);
  assert.equal(rows[2].output_data, '{"ok":true}');
  assert.equal(rows[3].error_message, "synthetic legacy failure");

  const names = new Set(db.prepare("SELECT name FROM sqlite_schema").all().map(row => row.name));
  for (const name of [
    "agent_task_events", "agent_task_outbox", "agent_task_queue_inbox",
    "agent_task_effects", "agent_task_effect_events", "agent_task_recovery_audit",
    "idx_agent_tasks_idempotency_scope_key", "idx_agent_tasks_recovery_due",
    "idx_agent_tasks_lease_expiry", "idx_agent_task_events_task_created",
    "idx_agent_task_events_correlation", "idx_agent_task_outbox_delivery",
    "idx_agent_task_outbox_task_created", "idx_agent_task_queue_inbox_task",
    "idx_agent_task_effects_task_state", "idx_agent_task_effect_events_task_created",
    "idx_agent_task_recovery_audit_task_created", "idx_agent_task_recovery_audit_created",
    "idx_agent_tasks_recovery_transition_id",
    "agent_task_events_block_update", "agent_task_events_block_delete",
    "agent_task_effects_identity_immutable", "agent_task_effects_valid_transition",
    "agent_task_effects_append_insert_event", "agent_task_effects_append_transition_event",
    "agent_task_effect_events_block_update", "agent_task_effect_events_block_delete",
    "agent_task_recovery_audit_block_update", "agent_task_recovery_audit_block_delete"
  ]) assert.ok(names.has(name), `Missing schema object: ${name}`);

  const inboxColumns = new Set(db.prepare("PRAGMA table_info(agent_task_queue_inbox)").all().map(row => row.name));
  assert.ok(inboxColumns.has("heartbeat_at"));
  const taskColumns = new Set(db.prepare("PRAGMA table_info(agent_tasks)").all().map(row => row.name));
  assert.ok(taskColumns.has("recovery_transition_id"));
  const transitionIndex = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'index' AND name = ?").get("idx_agent_tasks_recovery_transition_id");
  assert.match(transitionIndex.sql, /CREATE UNIQUE INDEX/i);
  assert.match(transitionIndex.sql, /WHERE recovery_transition_id IS NOT NULL/i);
  const auditColumns = new Set(db.prepare("PRAGMA table_info(agent_task_recovery_audit)").all().map(row => row.name));
  assert.deepEqual([...auditColumns].sort(), [
    "agent_id", "created_at", "decision", "event_id", "observed_at",
    "reason_code", "stage", "task_id"
  ].sort());

  db.prepare(`
    INSERT INTO agent_task_recovery_audit
      (event_id, task_id, agent_id, stage, decision, reason_code, observed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    "0123456789abcdef0123456789abcdef", 101, "synthetic-agent",
    "preview", "skip", "unspecified", "2026-12-22T00:00:00.000Z"
  );
  assert.throws(() => db.exec("UPDATE agent_task_recovery_audit SET reason_code = 'retry_not_due'"),
    /append-only/);
  assert.throws(() => db.exec("DELETE FROM agent_task_recovery_audit"), /append-only/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});
