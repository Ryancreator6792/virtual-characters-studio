import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { consumeAgentTaskQueueMessage } from "../src/agents/agent-task-queue-consumer.js";
import {
  reserveAgentTaskQueueInbox,
  renewAgentTaskQueueInbox,
  completeAgentTaskQueueInbox
} from "../src/agents/agent-task-queue-inbox-store.js";
import { runAllowlistedDurableAgentTask } from "../src/agents/agent-task-durable-executor.js";

const recoveryMigration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8"
);
const inboxMigration = fs.readFileSync(
  new URL("../migrations/0007_durable_agent_task_queue_inbox.sql", import.meta.url), "utf8"
);
const inboxHeartbeatMigration = fs.readFileSync(
  new URL("../migrations/0019_monotonic_queue_inbox_heartbeats.sql", import.meta.url),
  "utf8"
);
const effectsMigration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url), "utf8"
);

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}
class D1Adapter {
  constructor(native) { this.native = native; }
  prepare(sql) { return new Statement(this.native, sql); }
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
      project_id INTEGER, character_id INTEGER, content_id INTEGER,
      agent_role TEXT NOT NULL, task_type TEXT NOT NULL,
      input_data TEXT, output_data TEXT, status TEXT DEFAULT 'queued',
      priority INTEGER DEFAULT 5, attempts INTEGER DEFAULT 0,
      error_message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      started_at TEXT, completed_at TEXT
    );
  `);
  native.exec(recoveryMigration);
  native.exec(inboxMigration);
  native.exec(effectsMigration);
  native.exec(inboxHeartbeatMigration);
  native.prepare(`
    INSERT INTO agent_tasks (
      agent_role, task_type, input_data, status, priority, attempts, recovery_state
    ) VALUES ('system_observer', 'task_queue_summary', '{}', 'queued', 5, 0, 'ready')
  `).run();
  return { native, db: new D1Adapter(native) };
}

const message = {
  eventId: "evt_coordinated_lease_0001",
  taskId: 1,
  idempotencyKey: "task:1:dispatch:v1",
  eventType: "agent_task_dispatch",
  payloadJson: JSON.stringify({
    version: 1, taskId: 1, eventId: "evt_coordinated_lease_0001"
  })
};

test("Queue redelivery cannot enter a task while both durable leases are renewed", async () => {
  const { native, db } = setup();
  let inboxTokenNumber = 0;
  let handlerExecutions = 0;
  const now = () => new Date().toISOString();
  const loadTask = async ({ taskId }) => {
    const row = await db.prepare(`
      SELECT id, project_id, character_id, content_id, agent_role, task_type,
        input_data, output_data, status, priority, attempts
      FROM agent_tasks WHERE id = ? LIMIT 1
    `).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id, projectId: row.project_id, characterId: row.character_id,
      contentId: row.content_id, agentId: row.agent_role, taskType: row.task_type,
      inputData: JSON.parse(row.input_data), outputData: null,
      status: row.status, priority: row.priority, attempts: row.attempts
    };
  };

  const dependencies = {
    loadTrustedDispatch: async () => ({ taskId: 1, agentId: "system_observer" }),
    reserveInbox: identity => reserveAgentTaskQueueInbox({
      db, ...identity, tokenFactory: () => (++inboxTokenNumber).toString().padStart(48, "0")
    }),
    renewInbox: identity => renewAgentTaskQueueInbox({ db, ...identity }),
    completeInbox: identity => completeAgentTaskQueueInbox({ db, ...identity }),
    now,
    inboxLeaseMs: 1000,
    inboxHeartbeatIntervalMs: 100,
    executeTask: ({ taskId, agentId }) => runAllowlistedDurableAgentTask({
      db, taskId, agentId, loadTask,
      handlers: {
        task_queue_summary: async () => {
          handlerExecutions += 1;
          await new Promise(resolve => setTimeout(resolve, 1450));
          return { queued: 0, longRunning: true };
        }
      },
      now: Date.now(),
      clock: () => Date.now(),
      leaseDurationMs: 1000,
      heartbeatIntervalMs: 100
    })
  };

  const firstExecution = consumeAgentTaskQueueMessage({ message, ...dependencies });
  await new Promise(resolve => setTimeout(resolve, 1150));
  const redelivery = await consumeAgentTaskQueueMessage({ message, ...dependencies });

  assert.equal(redelivery.acknowledged, false);
  assert.equal(redelivery.reason, "inbox_busy");
  assert.equal(handlerExecutions, 1);

  const firstResult = await firstExecution;
  assert.equal(firstResult.acknowledged, true);
  assert.equal(firstResult.executed, true);
  assert.equal(handlerExecutions, 1);

  const task = native.prepare(
    "SELECT status, attempts, lease_token FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(task.status, "completed");
  assert.equal(task.attempts, 1);
  assert.equal(task.lease_token, null);

  const inbox = native.prepare(
    "SELECT state, attempt_count, lease_token FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.attempt_count, 1);
  assert.equal(inbox.lease_token, null);
  native.close();
});

test("inbox lease loss aborts the trusted durable handler and quarantines its outcome", async () => {
  const { native, db } = setup();
  let handlerAborted = false;
  let completedInbox = false;
  const now = () => new Date().toISOString();
  const loadTask = async ({ taskId }) => {
    const row = await db.prepare(`
      SELECT id, project_id, character_id, content_id, agent_role, task_type,
        input_data, output_data, status, priority, attempts
      FROM agent_tasks WHERE id = ? LIMIT 1
    `).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id, projectId: row.project_id, characterId: row.character_id,
      contentId: row.content_id, agentId: row.agent_role, taskType: row.task_type,
      inputData: JSON.parse(row.input_data), outputData: null,
      status: row.status, priority: row.priority, attempts: row.attempts
    };
  };

  const result = await consumeAgentTaskQueueMessage({
    message,
    loadTrustedDispatch: async () => ({ taskId: 1, agentId: "system_observer" }),
    reserveInbox: identity => reserveAgentTaskQueueInbox({
      db, ...identity, tokenFactory: () => "i".repeat(48)
    }),
    renewInbox: async () => false,
    completeInbox: async identity => {
      completedInbox = true;
      return completeAgentTaskQueueInbox({ db, ...identity });
    },
    executeTask: ({ taskId, agentId, signal }) => runAllowlistedDurableAgentTask({
      db, taskId, agentId, loadTask, signal,
      handlers: {
        task_queue_summary: async ({ signal: handlerSignal }) => {
          await new Promise(resolve => {
            if (handlerSignal.aborted) return resolve();
            handlerSignal.addEventListener("abort", resolve, { once: true });
          });
          handlerAborted = handlerSignal.aborted;
          return { mustNotBePersisted: true };
        }
      },
      now: Date.now(),
      clock: () => Date.now(),
      leaseDurationMs: 1000,
      heartbeatIntervalMs: 100
    }),
    now,
    inboxLeaseMs: 1000,
    inboxHeartbeatIntervalMs: 50
  });

  assert.equal(handlerAborted, true);
  assert.equal(result.acknowledged, false);
  assert.equal(result.reason, "inbox_lease_lost");
  assert.equal(completedInbox, false);

  const task = native.prepare(
    "SELECT status, recovery_state, output_data FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(task.status, "failed");
  assert.equal(task.recovery_state, "awaiting_reconciliation");
  assert.equal(task.output_data, null);

  const inbox = native.prepare(
    "SELECT state, lease_token FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(inbox.state, "processing");
  assert.equal(inbox.lease_token, "i".repeat(48));
  native.close();
});

test("reclaims the inbox after a heartbeat error and safely completes the retried delivery", async () => {
  const { native, db } = setup();
  let inboxTokenNumber = 0;
  let renewalCalls = 0;
  let executionCalls = 0;
  let currentTime = "2026-12-19T12:00:00.000Z";
  const now = () => currentTime;
  const dependencies = {
    loadTrustedDispatch: async () => ({ taskId: 1, agentId: "system_observer" }),
    reserveInbox: identity => reserveAgentTaskQueueInbox({
      db, ...identity, now: now(), leaseMs: 1000,
      tokenFactory: () => (++inboxTokenNumber).toString().padStart(48, "0")
    }),
    renewInbox: identity => {
      renewalCalls += 1;
      if (renewalCalls === 1) throw new Error("transient heartbeat storage failure");
      return renewAgentTaskQueueInbox({ db, ...identity, now: now(), leaseMs: 1000 });
    },
    completeInbox: identity => completeAgentTaskQueueInbox({
      db, ...identity, now: now()
    }),
    now,
    inboxLeaseMs: 1000,
    inboxHeartbeatIntervalMs: 50,
    executeTask: async ({ signal }) => {
      executionCalls += 1;
      if (executionCalls === 1) {
        await new Promise(resolve => {
          if (signal.aborted) return resolve();
          signal.addEventListener("abort", resolve, { once: true });
        });
        return { executed: true, task: { status: "completed" } };
      }
      return { executed: true, task: { status: "completed" } };
    }
  };

  const interrupted = await consumeAgentTaskQueueMessage({ message, ...dependencies });
  assert.equal(interrupted.acknowledged, false);
  assert.equal(interrupted.reason, "inbox_lease_lost");
  assert.equal(executionCalls, 1);

  const beforeReclaim = native.prepare(
    "SELECT state, lease_token, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(beforeReclaim.state, "processing");
  assert.equal(beforeReclaim.lease_token, "1".padStart(48, "0"));
  assert.equal(beforeReclaim.attempt_count, 1);

  currentTime = "2026-12-19T12:00:01.001Z";
  const retried = await consumeAgentTaskQueueMessage({ message, ...dependencies });
  assert.equal(retried.acknowledged, true);
  assert.equal(retried.executed, true);
  assert.equal(executionCalls, 2);

  const finalInbox = native.prepare(
    "SELECT state, lease_token, attempt_count, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(finalInbox.state, "processed");
  assert.equal(finalInbox.lease_token, null);
  assert.equal(finalInbox.attempt_count, 2);
  assert.equal(finalInbox.outcome, "executed");
  native.close();
});

test("persistent inbox deduplication prevents execution on a delayed redelivery", async () => {
  const { native, db } = setup();
  let executionCalls = 0;
  let currentTime = "2026-12-19T12:00:00.000Z";
  const now = () => currentTime;
  const loadTask = async ({ taskId }) => {
    const row = await db.prepare(`
      SELECT id, project_id, character_id, content_id, agent_role, task_type,
        input_data, output_data, status, priority, attempts
      FROM agent_tasks WHERE id = ? LIMIT 1
    `).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id, projectId: row.project_id, characterId: row.character_id,
      contentId: row.content_id, agentId: row.agent_role, taskType: row.task_type,
      inputData: JSON.parse(row.input_data), outputData: null,
      status: row.status, priority: row.priority, attempts: row.attempts
    };
  };
  const dependencies = {
    loadTrustedDispatch: async () => ({ taskId: 1, agentId: "system_observer" }),
    reserveInbox: identity => reserveAgentTaskQueueInbox({
      db, ...identity, now: now(), leaseMs: 1000
    }),
    renewInbox: identity => renewAgentTaskQueueInbox({
      db, ...identity, now: now(), leaseMs: 1000
    }),
    completeInbox: identity => completeAgentTaskQueueInbox({
      db, ...identity, now: now()
    }),
    now,
    inboxLeaseMs: 1000,
    inboxHeartbeatIntervalMs: 100,
    executeTask: identity => {
      executionCalls += 1;
      return runAllowlistedDurableAgentTask({
        db, ...identity, loadTask,
        handlers: {
          task_queue_summary: async () => ({ queued: 0, completed: true })
        },
        now: Date.now(),
        clock: () => Date.now(),
        leaseDurationMs: 1000,
        heartbeatIntervalMs: 100
      });
    }
  };

  const firstDelivery = await consumeAgentTaskQueueMessage({ message, ...dependencies });
  assert.equal(firstDelivery.acknowledged, true);
  assert.equal(firstDelivery.executed, true);
  assert.equal(executionCalls, 1);

  currentTime = "2027-01-28T12:00:00.000Z";
  const delayedRedelivery = await consumeAgentTaskQueueMessage({ message, ...dependencies });
  assert.equal(delayedRedelivery.acknowledged, true);
  assert.equal(delayedRedelivery.duplicate, true);
  assert.equal(delayedRedelivery.reason, "already_processed");
  assert.equal(executionCalls, 1);

  const task = native.prepare(
    "SELECT status, attempts FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(task.status, "completed");
  assert.equal(task.attempts, 1);

  const inbox = native.prepare(
    "SELECT state, attempt_count, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.attempt_count, 1);
  assert.equal(inbox.outcome, "executed");
  native.close();
});

test("reclaims an inbox reservation after consumer interruption before durable task execution", async () => {
  const { native, db } = setup();
  let inboxTokenNumber = 0;
  let executionCalls = 0;
  let currentTime = "2026-12-19T12:00:00.000Z";
  const now = () => currentTime;
  const loadTask = async ({ taskId }) => {
    const row = await db.prepare(`
      SELECT id, project_id, character_id, content_id, agent_role, task_type,
        input_data, output_data, status, priority, attempts
      FROM agent_tasks WHERE id = ? LIMIT 1
    `).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id, projectId: row.project_id, characterId: row.character_id,
      contentId: row.content_id, agentId: row.agent_role, taskType: row.task_type,
      inputData: JSON.parse(row.input_data), outputData: null,
      status: row.status, priority: row.priority, attempts: row.attempts
    };
  };
  const dependencies = {
    loadTrustedDispatch: async () => ({ taskId: 1, agentId: "system_observer" }),
    reserveInbox: identity => reserveAgentTaskQueueInbox({
      db, ...identity, now: now(), leaseMs: 1000,
      tokenFactory: () => (++inboxTokenNumber).toString().padStart(48, "0")
    }),
    renewInbox: identity => renewAgentTaskQueueInbox({
      db, ...identity, now: now(), leaseMs: 1000
    }),
    completeInbox: identity => completeAgentTaskQueueInbox({
      db, ...identity, now: now()
    }),
    now,
    inboxLeaseMs: 1000,
    inboxHeartbeatIntervalMs: 100,
    executeTask: async identity => {
      executionCalls += 1;
      if (executionCalls === 1) {
        throw new Error("simulated consumer interruption before durable claim");
      }
      return runAllowlistedDurableAgentTask({
        db, ...identity, loadTask,
        handlers: {
          task_queue_summary: async () => ({ recovered: true })
        },
        now: Date.now(),
        clock: () => Date.now(),
        leaseDurationMs: 1000,
        heartbeatIntervalMs: 100
      });
    }
  };

  const interrupted = await consumeAgentTaskQueueMessage({ message, ...dependencies });
  assert.equal(interrupted.acknowledged, false);
  assert.equal(interrupted.reason, "execution_outcome_unknown");
  assert.equal(executionCalls, 1);

  const interruptedTask = native.prepare(
    "SELECT status, attempts FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(interruptedTask.status, "queued");
  assert.equal(interruptedTask.attempts, 0);

  const reservedInbox = native.prepare(
    "SELECT state, lease_token, lease_expires_at, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(reservedInbox.state, "processing");
  assert.equal(reservedInbox.lease_token, "1".padStart(48, "0"));
  assert.equal(reservedInbox.attempt_count, 1);

  currentTime = "2026-12-19T12:00:01.001Z";
  const recovered = await consumeAgentTaskQueueMessage({ message, ...dependencies });
  assert.equal(recovered.acknowledged, true);
  assert.equal(recovered.executed, true);
  assert.equal(executionCalls, 2);

  const finalTask = native.prepare(
    "SELECT status, attempts, lease_token FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(finalTask.status, "completed");
  assert.equal(finalTask.attempts, 1);
  assert.equal(finalTask.lease_token, null);

  const finalInbox = native.prepare(
    "SELECT state, lease_token, attempt_count, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(message.eventId);
  assert.equal(finalInbox.state, "processed");
  assert.equal(finalInbox.lease_token, null);
  assert.equal(finalInbox.attempt_count, 2);
  assert.equal(finalInbox.outcome, "executed");
  native.close();
});
