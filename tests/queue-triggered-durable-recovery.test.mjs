import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  createTrustedDurableQueueWorkerEventHandler
} from "../src/agents/trusted-durable-queue-worker-event-handler.js";

const migrationPaths = [
  "../migrations/0006_durable_agent_task_recovery.sql",
  "../migrations/0007_durable_agent_task_queue_inbox.sql",
  "../migrations/0008_durable_agent_task_effect_journal.sql",
  "../migrations/0009_durable_task_recovery_audit.sql",
  "../migrations/0010_atomic_recovery_audit_transition.sql",
  "../migrations/0019_monotonic_queue_inbox_heartbeats.sql"
];
const migrations = migrationPaths.map(path =>
  fs.readFileSync(new URL(path, import.meta.url), "utf8")
);
const fixedNow = "2026-12-27T16:00:00.000Z";

class Statement {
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
  prepare(sql) { return new Statement(this.native, sql); }
  async batch(statements) {
    this.native.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.native.exec("COMMIT");
      return results;
    } catch (error) {
      this.native.exec("ROLLBACK");
      throw error;
    }
  }
}

function setup() {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys = ON;");
  native.exec(`
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);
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
  return { native, db: new D1Adapter(native) };
}

function seedDispatch(native) {
  const eventId = "evt_queue_recovery_test_0001";
  const idempotencyKey = "task:1:dispatch:v1";
  const taskId = 1;
  native.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, input_data, status, priority, attempts, recovery_state)
    VALUES (?, 'system_observer', 'agent_registry_snapshot', '{}', 'queued', 5, 0, 'ready')
  `).run(taskId);
  native.prepare(`
    INSERT INTO agent_task_events (event_id, task_id, event_type)
    VALUES (?, ?, 'agent_task_dispatch')
  `).run(eventId, taskId);
  native.prepare(`
    INSERT INTO agent_task_outbox
      (event_id, task_id, dedupe_key, event_type, payload_json, available_at)
    VALUES (?, ?, ?, 'agent_task_dispatch', ?, ?)
  `).run(
    eventId,
    taskId,
    idempotencyKey,
    JSON.stringify({ version: 1, taskId, eventId }),
    fixedNow
  );
  return {
    eventId,
    taskId,
    idempotencyKey,
    eventType: "agent_task_dispatch",
    payloadJson: JSON.stringify({ version: 1, taskId, eventId })
  };
}

function seedExpiredLease(native) {
  native.prepare(`
    INSERT INTO agent_tasks (
      id, agent_role, task_type, input_data, status, priority, attempts,
      recovery_state, lease_token, lease_expires_at, heartbeat_at,
      lease_generation, created_at, started_at
    )
    VALUES (
      2, 'system_observer', 'agent_registry_snapshot', '{}', 'processing', 5, 1,
      'ready', 'expired-lease-token-00000002',
      '2026-12-27T15:59:00.000Z', '2026-12-27T15:58:00.000Z',
      1, '2026-12-27T15:00:00.000Z', '2026-12-27T15:58:00.000Z'
    )
  `).run();
}

function queueMessage(body) {
  const calls = [];
  return {
    body,
    calls,
    ack: async () => { calls.push("ack"); },
    retry: async options => { calls.push(["retry", options]); }
  };
}

function createHandler(db) {
  return createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });
}

test("a valid Nonprod Queue event runs one bounded recovery pass after durable inbox handling", async () => {
  const { native, db } = setup();
  try {
    const envelope = seedDispatch(native);
    seedExpiredLease(native);
    const delivery = queueMessage(envelope);

    const result = await createHandler(db)({ messages: [delivery] });

    assert.equal(result.received, 1);
    assert.equal(result.acknowledged, 1);
    assert.equal(result.retried, 0);
    assert.deepEqual(delivery.calls, ["ack"]);
    assert.equal(result.recovery.mode, "recover");
    assert.equal(result.recovery.trigger, "nonprod_queue_event");
    assert.equal(result.recovery.runtimeActivation, "deployment_required");
    assert.equal(result.recovery.candidateCount, 1);
    assert.equal(result.recovery.processed, 1);
    assert.deepEqual(result.recovery.outcomes, [{
      taskId: 2,
      agentId: "system_observer",
      action: "recovery_classified",
      reason: "reclaim_ready",
      retryScheduled: true
    }]);

    const recovered = native.prepare(`
      SELECT status, recovery_state, lease_token, lease_generation, next_attempt_at
      FROM agent_tasks WHERE id = 2
    `).get();
    assert.equal(recovered.status, "queued");
    assert.equal(recovered.recovery_state, "retry_wait");
    assert.equal(recovered.lease_token, null);
    assert.equal(recovered.lease_generation, 2);
    assert.ok(Date.parse(recovered.next_attempt_at) > Date.parse(fixedNow));
    assert.equal(
      native.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit WHERE task_id = 2").get().count,
      1
    );

    const dispatched = native.prepare(
      "SELECT status FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(dispatched.status, "completed");
  } finally {
    native.close();
  }
});

test("malformed Queue envelopes retry without triggering durable recovery scans", async () => {
  const { native, db } = setup();
  try {
    seedExpiredLease(native);
    const malformed = queueMessage({
      eventId: "not-a-valid-event",
      taskId: 2,
      idempotencyKey: "task:2:dispatch:v1",
      eventType: "agent_task_dispatch",
      payloadJson: "{}"
    });

    const result = await createHandler(db)({ messages: [malformed] });

    assert.deepEqual(result, {
      received: 1,
      acknowledged: 0,
      retried: 1
    });
    assert.deepEqual(malformed.calls, [["retry", { delaySeconds: 43 }]]);
    const task = native.prepare(
      "SELECT status, recovery_state FROM agent_tasks WHERE id = 2"
    ).get();
    assert.equal(task.status, "processing");
    assert.equal(task.recovery_state, "ready");
    assert.equal(
      native.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count,
      0
    );
  } finally {
    native.close();
  }
});

test("a well-formed but untrusted envelope cannot trigger durable recovery", async () => {
  const { native, db } = setup();
  try {
    seedExpiredLease(native);
    const eventId = "evt_untrusted_recovery_test_0001";
    const untrusted = queueMessage({
      eventId,
      taskId: 2,
      idempotencyKey: "task:2:untrusted-dispatch:v1",
      eventType: "agent_task_dispatch",
      payloadJson: JSON.stringify({ version: 1, taskId: 2, eventId })
    });

    const result = await createHandler(db)({ messages: [untrusted] });

    assert.deepEqual(result, {
      received: 1,
      acknowledged: 1,
      retried: 0
    });
    assert.deepEqual(untrusted.calls, ["ack"]);
    const task = native.prepare(
      "SELECT status, recovery_state FROM agent_tasks WHERE id = 2"
    ).get();
    assert.equal(task.status, "processing");
    assert.equal(task.recovery_state, "ready");
    assert.equal(
      native.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count,
      0
    );
  } finally {
    native.close();
  }
});
