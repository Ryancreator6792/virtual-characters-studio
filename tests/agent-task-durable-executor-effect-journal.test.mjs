import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { runAllowlistedDurableAgentTask } from "../src/agents/agent-task-durable-executor.js";
import { getAgentTaskSideEffectOutcome } from "../src/agents/agent-task-side-effect-outcome.js";

const migrations = [
  fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8"),
  fs.readFileSync(new URL("../migrations/0007_durable_agent_task_queue_inbox.sql", import.meta.url), "utf8"),
  fs.readFileSync(new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url), "utf8")
];
const now = "2026-12-26T13:00:00.000Z";
const taskId = 41;

class D1Statement {
  constructor(native, sql) {
    this.native = native;
    this.sql = sql;
    this.values = [];
  }
  bind(...values) { this.values = values; return this; }
  async first() { return this.native.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.native.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.native.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}

class D1Adapter {
  constructor(native) { this.native = native; }
  prepare(sql) { return new D1Statement(this.native, sql); }
}

function openDatabase(databasePath, initialize = false) {
  const native = new DatabaseSync(databasePath);
  native.exec("PRAGMA foreign_keys = ON;");
  if (initialize) {
    native.exec(`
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
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        started_at TEXT,
        completed_at TEXT
      );
    `);
    for (const migration of migrations) native.exec(migration);
    native.prepare(`
      INSERT INTO agent_tasks (
        id, agent_role, task_type, input_data, status, priority,
        attempts, created_at
      ) VALUES (?, 'system_observer', 'agent_registry_snapshot', '{}', 'queued', 5, 0, ?)
    `).run(taskId, now);
    native.prepare("UPDATE agent_tasks SET recovery_state = 'ready' WHERE id = ?").run(taskId);
  }
  return { native, db: new D1Adapter(native) };
}

async function loadTask({ db, taskId: id }) {
  const row = await db.prepare(`
    SELECT id, agent_role, task_type, input_data, output_data, status,
      priority, attempts, recovery_state, lease_generation,
      lease_expires_at, heartbeat_at, stage_key, stage_version, checkpoint_json
    FROM agent_tasks WHERE id = ? LIMIT 1
  `).bind(id).first();
  if (!row) return null;
  return {
    id: row.id,
    agentId: row.agent_role,
    taskType: row.task_type,
    inputData: row.input_data ? JSON.parse(row.input_data) : null,
    outputData: row.output_data ? JSON.parse(row.output_data) : null,
    status: row.status,
    priority: row.priority,
    attempts: row.attempts,
    recoveryState: row.recovery_state,
    leaseGeneration: row.lease_generation,
    leaseExpiresAt: row.lease_expires_at,
    heartbeatAt: row.heartbeat_at,
    stageKey: row.stage_key,
    stageVersion: row.stage_version,
    checkpoint: row.checkpoint_json ? JSON.parse(row.checkpoint_json) : null
  };
}

function execute(db, handler) {
  return runAllowlistedDurableAgentTask({
    db,
    taskId,
    agentId: "system_observer",
    loadTask,
    handlers: { agent_registry_snapshot: handler },
    now,
    clock: () => now,
    leaseDurationMs: 5000,
    heartbeatIntervalMs: 1000
  });
}

const effectIdentity = {
  operationKey: "snapshot:provider-operation",
  operationType: "provider.request",
  requestFingerprint: "c".repeat(64),
  provider: "synthetic-provider",
  correlationId: "executor-effect-journal-test"
};

test("durable handler receives fenced journal operations and ambiguous dispatch is quarantined across restart", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-executor-effect-restart-"));
  const databasePath = path.join(directory, "durable-tasks.sqlite");
  let connection = openDatabase(databasePath, true);
  let handlerInvocations = 0;

  try {
    const interrupted = await execute(connection.db, async ({ effects }) => {
      handlerInvocations += 1;
      const prepared = await effects.prepare(effectIdentity);
      assert.equal(prepared.created, true);
      const dispatching = await effects.beginDispatch({ effectId: prepared.effect.id });
      assert.equal(dispatching.transitioned, true);
      throw new Error("simulated process loss after durable dispatch intent");
    });

    assert.equal(interrupted.executed, false);
    assert.equal(interrupted.failed, true, JSON.stringify(interrupted));
    assert.equal(interrupted.reason, "task_requires_reconciliation");

    const failedTask = connection.native.prepare(
      "SELECT status, recovery_state, attempts, lease_token FROM agent_tasks WHERE id = ?"
    ).get(taskId);
    assert.equal(failedTask.status, "failed");
    assert.equal(failedTask.recovery_state, "awaiting_reconciliation");
    assert.equal(failedTask.attempts, 1);
    assert.equal(failedTask.lease_token, null);

    const effect = connection.native.prepare(
      "SELECT state, attempt_generation, last_lease_generation FROM agent_task_effects WHERE task_id = ?"
    ).get(taskId);
    assert.equal(effect.state, "unknown");
    assert.equal(effect.attempt_generation, 1);
    assert.equal(effect.last_lease_generation, 1);

    const outcome = await getAgentTaskSideEffectOutcome({ db: connection.db, taskId });
    assert.equal(outcome.outcome, "unknown");
    assert.equal(outcome.unresolvedEffectCount, 1);

    connection.native.close();
    connection = openDatabase(databasePath);
    const redelivery = await execute(connection.db, async () => {
      handlerInvocations += 1;
      return { mustNotRun: true };
    });
    assert.equal(redelivery.executed, false);
    assert.equal(redelivery.reason, "task_not_queued");
    assert.equal(handlerInvocations, 1);

    const events = connection.native.prepare(
      "SELECT from_state, to_state FROM agent_task_effect_events WHERE task_id = ? ORDER BY rowid"
    ).all(taskId).map(row => ({
      from_state: row.from_state,
      to_state: row.to_state
    }));
    assert.deepEqual(events, [
      { from_state: null, to_state: "prepared" },
      { from_state: "prepared", to_state: "dispatching" },
      { from_state: "dispatching", to_state: "unknown" }
    ]);
  } finally {
    try { connection.native.close(); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("durable handler must confirm an effect before task completion", async () => {
  const connection = openDatabase(":memory:", true);
  try {
    const completed = await execute(connection.db, async ({ effects }) => {
      const prepared = await effects.prepare({
        ...effectIdentity,
        operationKey: "snapshot:confirmed-operation"
      });
      const dispatching = await effects.beginDispatch({ effectId: prepared.effect.id });
      assert.equal(dispatching.transitioned, true);
      const applied = await effects.markApplied({
        effectId: prepared.effect.id,
        providerOperationId: "synthetic-provider-operation-41"
      });
      assert.equal(applied.transitioned, true);
      return { snapshotVersion: 1, totalAgents: 11 };
    });

    assert.equal(completed.executed, true);
    const task = connection.native.prepare(
      "SELECT status, attempts FROM agent_tasks WHERE id = ?"
    ).get(taskId);
    assert.equal(task.status, "completed");
    assert.equal(task.attempts, 1);
    const effect = connection.native.prepare(
      "SELECT state, provider_operation_id FROM agent_task_effects WHERE task_id = ?"
    ).get(taskId);
    assert.equal(effect.state, "applied");
    assert.equal(effect.provider_operation_id, "synthetic-provider-operation-41");
  } finally {
    connection.native.close();
  }
});

test("an unconfirmed dispatch cannot complete and is normalized to unknown", async () => {
  const connection = openDatabase(":memory:", true);
  try {
    const result = await execute(connection.db, async ({ effects }) => {
      const prepared = await effects.prepare({
        ...effectIdentity,
        operationKey: "snapshot:unconfirmed-operation"
      });
      const dispatching = await effects.beginDispatch({ effectId: prepared.effect.id });
      assert.equal(dispatching.transitioned, true);
      return { snapshotVersion: 1 };
    });

    assert.equal(result.executed, false);
    assert.equal(result.failed, true, JSON.stringify(result));
    const task = connection.native.prepare(
      "SELECT status, recovery_state FROM agent_tasks WHERE id = ?"
    ).get(taskId);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    const effect = connection.native.prepare(
      "SELECT state, error_class FROM agent_task_effects WHERE task_id = ?"
    ).get(taskId);
    assert.equal(effect.state, "unknown");
    assert.equal(effect.error_class, "executor_interrupted");
  } finally {
    connection.native.close();
  }
});
