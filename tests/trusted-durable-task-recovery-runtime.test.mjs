import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { getAgentTaskForRecovery } from "../src/agents/agent-task-lease-store.js";
import { runTrustedDurableTaskRecoveryPass } from "../src/agents/agent-task-runner.js";

const now = "2026-12-27T16:00:00.000Z";
const dueNow = "2026-12-27T16:10:00.000Z";
const migrationPaths = [
  "../migrations/0006_durable_agent_task_recovery.sql",
  "../migrations/0008_durable_agent_task_effect_journal.sql",
  "../migrations/0009_durable_task_recovery_audit.sql",
  "../migrations/0010_atomic_recovery_audit_transition.sql"
];
const migrations = migrationPaths.map(path => fs.readFileSync(new URL(path, import.meta.url), "utf8"));

class Statement {
  constructor(native, sql) { this.native = native; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.native.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.native.prepare(this.sql).all(...this.values) }; }
  runSync() {
    const result = this.native.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
  async run() { return this.runSync(); }
}

class LocalD1 {
  constructor(native) { this.native = native; }
  prepare(sql) { return new Statement(this.native, sql); }
  async batch(statements) {
    this.native.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map(statement => statement.runSync());
      this.native.exec("COMMIT");
      return results;
    } catch (error) {
      this.native.exec("ROLLBACK");
      throw error;
    }
  }
}

function fixture() {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys = ON;");
  native.exec(
    "CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT);" +
    "CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT);" +
    "CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);" +
    "CREATE TABLE agent_tasks (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, character_id INTEGER, " +
      "content_id INTEGER, agent_role TEXT NOT NULL, task_type TEXT NOT NULL, " +
      "input_data TEXT, output_data TEXT, status TEXT DEFAULT 'queued', " +
      "priority INTEGER DEFAULT 5, attempts INTEGER DEFAULT 0, error_message TEXT, " +
      "created_at TEXT DEFAULT CURRENT_TIMESTAMP, started_at TEXT, completed_at TEXT" +
    ");"
  );
  for (const migration of migrations) native.exec(migration);
  native.prepare(
    "INSERT INTO agent_tasks (" +
      "agent_role, task_type, input_data, status, priority, attempts, recovery_state, " +
      "lease_token, lease_expires_at, heartbeat_at, lease_generation, created_at, started_at" +
    ") VALUES (" +
      "'system_observer', 'agent_registry_snapshot', '{}', 'processing', 5, 1, 'ready', " +
      "'expired-lease-token-00000001', '2026-12-27T15:59:00.000Z', " +
      "'2026-12-27T15:58:00.000Z', 1, '2026-12-27T15:00:00.000Z', '2026-12-27T15:58:00.000Z'" +
    ")"
  ).run();
  return { native, db: new LocalD1(native) };
}

test("trusted recovery runtime defaults to read-only preview and does not expose lease credentials", async () => {
  const { native, db } = fixture();
  try {
    const before = native.prepare(
      "SELECT status, recovery_state, lease_token, lease_generation FROM agent_tasks WHERE id = 1"
    ).get();
    const task = await getAgentTaskForRecovery({ db, taskId: 1 });
    assert.equal(task.recoveryState, "ready");
    assert.equal(task.status, "processing");
    assert.equal(Object.hasOwn(task, "leaseToken"), false);

    const preview = await runTrustedDurableTaskRecoveryPass({ db, now });
    assert.equal(preview.mode, "preview");
    assert.equal(preview.candidateCount, 1);
    assert.equal(preview.recoveryInvoked, false);
    assert.equal(preview.automaticTriggerEnabled, false);
    assert.deepEqual(native.prepare(
      "SELECT status, recovery_state, lease_token, lease_generation FROM agent_tasks WHERE id = 1"
    ).get(), before);
    assert.equal(native.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);
  } finally {
    native.close();
  }
});

test("explicit recovery pass classifies expired lease, then a later due pass executes only the private allowlisted handler", async () => {
  const { native, db } = fixture();
  try {
    const recovered = await runTrustedDurableTaskRecoveryPass({
      db, now, mode: "recover", clock: () => Date.parse(now)
    });
    assert.equal(recovered.mode, "recover");
    assert.equal(recovered.recoveryInvoked, true);
    assert.equal(recovered.automaticTriggerEnabled, false);
    assert.equal(recovered.coordination.results[0].action, "recovery_classified");
    assert.equal(recovered.coordination.results[0].recovery.recovered, true);
    assert.equal(recovered.coordination.results[0].recovery.decision, "reclaim_ready");
    assert.equal(recovered.coordination.results[0].recovery.retryScheduled, true);

    const waiting = native.prepare(
      "SELECT status, recovery_state, next_attempt_at, lease_token, lease_generation FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(waiting.status, "queued");
    assert.equal(waiting.recovery_state, "retry_wait");
    assert.equal(waiting.lease_token, null);
    assert.equal(waiting.lease_generation, 2);
    assert.ok(Date.parse(waiting.next_attempt_at) > Date.parse(now));
    const retrySnapshot = await getAgentTaskForRecovery({ db, taskId: 1 });
    assert.equal(retrySnapshot.nextAttemptAt, waiting.next_attempt_at);
    assert.equal(native.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 1);

    const executed = await runTrustedDurableTaskRecoveryPass({
      db, now: dueNow, mode: "recover", clock: () => Date.parse(dueNow)
    });
    assert.equal(executed.candidateCount, 1);
    assert.equal(executed.coordination.results[0].action, "execution_attempted");
    assert.equal(executed.coordination.results[0].execution.executed, true);

    const completed = native.prepare(
      "SELECT status, recovery_state, lease_token, lease_generation, attempts FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(completed.status, "completed");
    assert.equal(completed.recovery_state, "ready");
    assert.equal(completed.lease_token, null);
    assert.equal(completed.lease_generation, 3);
    assert.equal(completed.attempts, 2);
  } finally {
    native.close();
  }
});

test("trusted runtime rejects missing database and invalid clock before scanning", async () => {
  await assert.rejects(runTrustedDurableTaskRecoveryPass({}), /valid D1 database/);
  await assert.rejects(runTrustedDurableTaskRecoveryPass({
    db: { prepare() {} }, clock: "not-a-function"
  }), /trusted clock function/);
});
