import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createAtomicIdempotentRootAgentTask } from "../src/agents/agent-task-root-create-store.js";
import { createNonprodAgentQueueOutboxDispatcher } from "../src/agents/agent-queue-nonprod-outbox-dispatcher.js";
import { createTrustedDurableQueueWorkerEventHandler } from "../src/agents/trusted-durable-queue-worker-event-handler.js";
import { createAgentTaskQueueBatchHandler } from "../src/agents/agent-task-queue-batch-handler.js";
import { runAllowlistedDurableAgentTask } from "../src/agents/agent-task-durable-executor.js";
import { reserveAgentTaskQueueInbox } from "../src/agents/agent-task-queue-inbox-store.js";

const migrations = [
  fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8"),
  fs.readFileSync(new URL("../migrations/0007_durable_agent_task_queue_inbox.sql", import.meta.url), "utf8"),
  fs.readFileSync(new URL("../migrations/0019_monotonic_queue_inbox_heartbeats.sql", import.meta.url), "utf8"),
  fs.readFileSync(new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url), "utf8")
];
const initialNow = "2026-12-26T12:00:00.000Z";

class Statement {
  constructor(native, sql) {
    this.native = native;
    this.sql = sql;
    this.values = [];
  }
  bind(...values) {
    this.values = values;
    return this;
  }
  async first() {
    return this.native.prepare(this.sql).get(...this.values) ?? null;
  }
  async run() {
    const result = this.native.prepare(this.sql).run(...this.values);
    return {
      meta: {
        changes: Number(result.changes),
        last_row_id: Number(result.lastInsertRowid)
      }
    };
  }
}

class D1Adapter {
  constructor(native) {
    this.native = native;
  }
  prepare(sql) {
    return new Statement(this.native, sql);
  }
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

function openDatabase(databasePath, initialize = false) {
  const native = new DatabaseSync(databasePath);
  native.exec("PRAGMA foreign_keys = ON;");
  if (initialize) {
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
  }
  return { native, db: new D1Adapter(native) };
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

test("recovers the complete root-task outbox-to-consumer chain after a real SQLite process restart", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-outbox-chain-restart-"));
  const databasePath = path.join(directory, "durable-tasks.sqlite");
  let connection = openDatabase(databasePath, true);
  const acceptedMessages = [];
  let currentNow = initialNow;

  try {
    const created = await createAtomicIdempotentRootAgentTask({
      db: connection.db,
      creatorAgentId: "production_manager",
      agentId: "system_observer",
      taskType: "agent_registry_snapshot",
      inputData: {},
      idempotencyScope: "process-restart-e2e-v1",
      idempotencyKey: "root-task-outbox-restart-0001"
    });
    assert.equal(created.created, true);
    connection.native.prepare(
      "UPDATE agent_task_outbox SET available_at = ? WHERE event_id = ?"
    ).run(initialNow, created.eventId);

    const firstDispatcher = createNonprodAgentQueueOutboxDispatcher({
      env: {
        DB: connection.db,
        AGENT_TASK_QUEUE: {
          async send(envelope) {
            acceptedMessages.push(envelope);
            throw new Error("simulated transport response loss after acceptance");
          }
        }
      },
      clock: () => currentNow,
      retryRandom: () => 0
    });

    const ambiguous = await firstDispatcher();
    assert.equal(ambiguous.outcomes[0].reason, "retry_scheduled");
    assert.equal(acceptedMessages.length, 1);
    const retry = connection.native.prepare(
      "SELECT delivery_state, attempt_count, available_at FROM agent_task_outbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(retry.delivery_state, "pending");
    assert.equal(retry.attempt_count, 1);

    // Simulate process termination and reopen the same on-disk database.
    currentNow = retry.available_at;
    connection.native.close();
    connection = openDatabase(databasePath);

    const restartedDispatcher = createNonprodAgentQueueOutboxDispatcher({
      env: {
        DB: connection.db,
        AGENT_TASK_QUEUE: {
          async send(envelope) {
            acceptedMessages.push(envelope);
          }
        }
      },
      clock: () => currentNow,
      retryRandom: () => 0
    });

    const recovered = await restartedDispatcher();
    assert.equal(recovered.outcomes[0].reason, "delivered");
    assert.equal(acceptedMessages.length, 2);
    assert.deepEqual(acceptedMessages[1], acceptedMessages[0]);
    assert.equal(acceptedMessages[1].eventId, created.eventId);
    assert.equal(
      acceptedMessages[1].idempotencyKey,
      connection.native.prepare(
        "SELECT dedupe_key FROM agent_task_outbox WHERE event_id = ?"
      ).get(created.eventId).dedupe_key
    );

    const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
      env: { DB: connection.db },
      clock: () => currentNow,
      now: () => currentNow,
      retryDelaySeconds: 43
    });
    const firstDelivery = queueMessage(acceptedMessages[0]);
    const redelivery = queueMessage(acceptedMessages[1]);
    const firstResult = await handleQueueBatch({ messages: [firstDelivery] });
    const duplicateResult = await handleQueueBatch({ messages: [redelivery] });

    assert.deepEqual(firstResult, { received: 1, acknowledged: 1, retried: 0 });
    assert.deepEqual(duplicateResult, { received: 1, acknowledged: 1, retried: 0 });
    assert.deepEqual(firstDelivery.calls, ["ack"]);
    assert.deepEqual(redelivery.calls, ["ack"]);

    const task = connection.native.prepare(
      "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(task.status, "completed");
    assert.equal(task.attempts, 1);
    assert.ok(JSON.parse(task.output_data).totalAgents > 0);

    const inbox = connection.native.prepare(
      "SELECT state, attempt_count, lease_token FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(inbox.state, "processed");
    assert.equal(inbox.attempt_count, 1);
    assert.equal(inbox.lease_token, null);

    const outbox = connection.native.prepare(
      "SELECT delivery_state, attempt_count, lease_token FROM agent_task_outbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(outbox.delivery_state, "delivered");
    assert.equal(outbox.attempt_count, 2);
    assert.equal(outbox.lease_token, null);
  } finally {
    try { connection.native.close(); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});


test("recovers a Queue consumer crash after durable task completion and before inbox acknowledgement", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-consumer-crash-restart-"));
  const databasePath = path.join(directory, "durable-tasks.sqlite");
  let connection = openDatabase(databasePath, true);
  let currentNow = initialNow;
  let handlerExecutions = 0;

  const loadTask = async ({ db, taskId }) => {
    const row = await db.prepare(
      "SELECT id, agent_role, task_type, input_data, output_data, status, priority, attempts " +
      "FROM agent_tasks WHERE id = ? LIMIT 1"
    ).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id,
      agentId: row.agent_role,
      taskType: row.task_type,
      inputData: JSON.parse(row.input_data),
      outputData: row.output_data ? JSON.parse(row.output_data) : null,
      status: row.status,
      priority: row.priority,
      attempts: row.attempts
    };
  };

  const createExecutor = ({ db, loseResponseAfterCommit = false }) => async ({ taskId, agentId }) => {
    const result = await runAllowlistedDurableAgentTask({
      db,
      taskId,
      agentId,
      loadTask,
      handlers: {
        agent_registry_snapshot: async () => {
          handlerExecutions += 1;
          return { snapshotVersion: 1, agentCount: 11 };
        }
      },
      now: currentNow,
      clock: () => currentNow,
      leaseDurationMs: 1000,
      heartbeatIntervalMs: 100
    });

    if (loseResponseAfterCommit && result.executed === true) {
      // Simulate abrupt process loss after the task transaction committed,
      // but before the Queue consumer can persist its inbox acknowledgement.
      throw new Error("simulated process loss after durable task commit");
    }
    return result;
  };

  try {
    const created = await createAtomicIdempotentRootAgentTask({
      db: connection.db,
      creatorAgentId: "production_manager",
      agentId: "system_observer",
      taskType: "agent_registry_snapshot",
      inputData: {},
      idempotencyScope: "consumer-crash-restart-v1",
      idempotencyKey: "consumer-crash-restart-root-0001"
    });
    assert.equal(created.created, true);

    const outbox = connection.native.prepare(
      "SELECT dedupe_key FROM agent_task_outbox WHERE event_id = ?"
    ).get(created.eventId);
    const message = {
      eventId: created.eventId,
      taskId: created.task.id,
      idempotencyKey: outbox.dedupe_key,
      eventType: "agent_task_dispatch",
      payloadJson: JSON.stringify({
        version: 1,
        taskId: created.task.id,
        eventId: created.eventId
      })
    };

    const firstDelivery = queueMessage(message);
    const firstHandler = createAgentTaskQueueBatchHandler({
      db: connection.db,
      executeTask: createExecutor({ db: connection.db, loseResponseAfterCommit: true }),
      now: () => currentNow,
      inboxLeaseMs: 1000,
      retryDelaySeconds: 47
    });

    const interrupted = await firstHandler({ messages: [firstDelivery] });
    assert.deepEqual(interrupted, { received: 1, acknowledged: 0, retried: 1 });
    assert.deepEqual(firstDelivery.calls, [["retry", { delaySeconds: 47 }]]);
    assert.equal(handlerExecutions, 1);

    const committedTask = connection.native.prepare(
      "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(committedTask.status, "completed");
    assert.equal(committedTask.attempts, 1);
    assert.deepEqual(JSON.parse(committedTask.output_data), {
      snapshotVersion: 1,
      agentCount: 11
    });

    const interruptedInbox = connection.native.prepare(
      "SELECT state, attempt_count, lease_token FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(interruptedInbox.state, "processing");
    assert.equal(interruptedInbox.attempt_count, 1);
    assert.ok(interruptedInbox.lease_token);

    // Terminate the first process and reopen the same durable SQLite file.
    connection.native.close();
    currentNow = new Date(Date.parse(currentNow) + 1001).toISOString();
    connection = openDatabase(databasePath);

    const restartedDelivery = queueMessage(message);
    const restartedHandler = createAgentTaskQueueBatchHandler({
      db: connection.db,
      executeTask: createExecutor({ db: connection.db }),
      now: () => currentNow,
      inboxLeaseMs: 1000,
      retryDelaySeconds: 47
    });
    const recovered = await restartedHandler({ messages: [restartedDelivery] });

    assert.deepEqual(recovered, { received: 1, acknowledged: 1, retried: 0 });
    assert.deepEqual(restartedDelivery.calls, ["ack"]);
    assert.equal(handlerExecutions, 1, "a completed durable task must not execute its handler twice");

    const finalTask = connection.native.prepare(
      "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(finalTask.status, "completed");
    assert.equal(finalTask.attempts, 1);
    assert.deepEqual(JSON.parse(finalTask.output_data), {
      snapshotVersion: 1,
      agentCount: 11
    });

    const finalInbox = connection.native.prepare(
      "SELECT state, attempt_count, lease_token, lease_expires_at, outcome " +
      "FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(finalInbox.state, "processed");
    assert.equal(finalInbox.attempt_count, 2);
    assert.equal(finalInbox.lease_token, null);
    assert.equal(finalInbox.lease_expires_at, null);
    assert.equal(finalInbox.outcome, "task_not_queued");
  } finally {
    try { connection.native.close(); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});


test("recovers a consumer process loss after inbox reservation but before durable task execution", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-inbox-reserve-restart-"));
  const databasePath = path.join(directory, "durable-tasks.sqlite");
  let connection = openDatabase(databasePath, true);
  let currentNow = initialNow;
  let handlerExecutions = 0;

  const loadTask = async ({ db, taskId }) => {
    const row = await db.prepare(
      "SELECT id, agent_role, task_type, input_data, output_data, status, priority, attempts " +
      "FROM agent_tasks WHERE id = ? LIMIT 1"
    ).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id,
      agentId: row.agent_role,
      taskType: row.task_type,
      inputData: JSON.parse(row.input_data),
      outputData: row.output_data ? JSON.parse(row.output_data) : null,
      status: row.status,
      priority: row.priority,
      attempts: row.attempts
    };
  };

  const createExecutor = db => async ({ taskId, agentId }) =>
    runAllowlistedDurableAgentTask({
      db,
      taskId,
      agentId,
      loadTask,
      handlers: {
        agent_registry_snapshot: async () => {
          handlerExecutions += 1;
          return { snapshotVersion: 1, agentCount: 11 };
        }
      },
      now: currentNow,
      clock: () => currentNow,
      leaseDurationMs: 1000,
      heartbeatIntervalMs: 100
    });

  try {
    const created = await createAtomicIdempotentRootAgentTask({
      db: connection.db,
      creatorAgentId: "production_manager",
      agentId: "system_observer",
      taskType: "agent_registry_snapshot",
      inputData: {},
      idempotencyScope: "consumer-pre-execution-restart-v1",
      idempotencyKey: "consumer-pre-execution-restart-root-0001"
    });
    assert.equal(created.created, true);

    const outbox = connection.native.prepare(
      "SELECT dedupe_key FROM agent_task_outbox WHERE event_id = ?"
    ).get(created.eventId);
    const message = {
      eventId: created.eventId,
      taskId: created.task.id,
      idempotencyKey: outbox.dedupe_key,
      eventType: "agent_task_dispatch",
      payloadJson: JSON.stringify({
        version: 1,
        taskId: created.task.id,
        eventId: created.eventId
      })
    };

    // The process dies immediately after its inbox lease is durably reserved.
    // No task lease is claimed and no handler side effect has started.
    const reservation = await reserveAgentTaskQueueInbox({
      db: connection.db,
      eventId: message.eventId,
      taskId: message.taskId,
      idempotencyKey: message.idempotencyKey,
      now: currentNow,
      leaseMs: 1000
    });
    assert.equal(reservation.reserved, true);
    assert.equal(handlerExecutions, 0);

    const beforeRestart = connection.native.prepare(
      "SELECT status, attempts FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(beforeRestart.status, "queued");
    assert.equal(beforeRestart.attempts, 0);

    const inboxBeforeRestart = connection.native.prepare(
      "SELECT state, attempt_count, lease_token FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(inboxBeforeRestart.state, "processing");
    assert.equal(inboxBeforeRestart.attempt_count, 1);
    assert.ok(inboxBeforeRestart.lease_token);

    // Reopen the same file after the inbox lease expires; redelivery must reclaim it.
    connection.native.close();
    currentNow = new Date(Date.parse(currentNow) + 1001).toISOString();
    connection = openDatabase(databasePath);

    const delivery = queueMessage(message);
    const restartedHandler = createAgentTaskQueueBatchHandler({
      db: connection.db,
      executeTask: createExecutor(connection.db),
      now: () => currentNow,
      inboxLeaseMs: 1000,
      retryDelaySeconds: 47
    });
    const recovered = await restartedHandler({ messages: [delivery] });

    assert.deepEqual(recovered, { received: 1, acknowledged: 1, retried: 0 });
    assert.deepEqual(delivery.calls, ["ack"]);
    assert.equal(handlerExecutions, 1);

    const finalTask = connection.native.prepare(
      "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(finalTask.status, "completed");
    assert.equal(finalTask.attempts, 1);
    assert.deepEqual(JSON.parse(finalTask.output_data), {
      snapshotVersion: 1,
      agentCount: 11
    });

    const finalInbox = connection.native.prepare(
      "SELECT state, attempt_count, lease_token, lease_expires_at, outcome " +
      "FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(finalInbox.state, "processed");
    assert.equal(finalInbox.attempt_count, 2);
    assert.equal(finalInbox.lease_token, null);
    assert.equal(finalInbox.lease_expires_at, null);
    assert.equal(finalInbox.outcome, "executed");
  } finally {
    try { connection.native.close(); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});


test("quarantines an interrupted task after Queue inbox lease loss and prevents replay after restart", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-inbox-lease-loss-restart-"));
  const databasePath = path.join(directory, "durable-tasks.sqlite");
  let connection = openDatabase(databasePath, true);
  let currentNow = initialNow;
  let handlerInvocations = 0;

  const loadTask = async ({ db, taskId }) => {
    const row = await db.prepare(
      "SELECT id, agent_role, task_type, input_data, output_data, status, priority, attempts " +
      "FROM agent_tasks WHERE id = ? LIMIT 1"
    ).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id,
      agentId: row.agent_role,
      taskType: row.task_type,
      inputData: JSON.parse(row.input_data),
      outputData: row.output_data ? JSON.parse(row.output_data) : null,
      status: row.status,
      priority: row.priority,
      attempts: row.attempts
    };
  };

  const createExecutor = db => async ({ taskId, agentId, signal }) =>
    runAllowlistedDurableAgentTask({
      db,
      taskId,
      agentId,
      loadTask,
      handlers: {
        agent_registry_snapshot: async ({ signal: taskSignal }) => {
          handlerInvocations += 1;
          await new Promise((resolve, reject) => {
            if (taskSignal.aborted) {
              reject(new Error("Execution was already aborted."));
              return;
            }
            taskSignal.addEventListener("abort", () => {
              reject(new Error("Inbox lease ownership was lost."));
            }, { once: true });
          });
          return { snapshotVersion: 1, agentCount: 11 };
        }
      },
      now: currentNow,
      clock: () => currentNow,
      leaseDurationMs: 5000,
      heartbeatIntervalMs: 1000,
      signal
    });

  try {
    const created = await createAtomicIdempotentRootAgentTask({
      db: connection.db,
      creatorAgentId: "production_manager",
      agentId: "system_observer",
      taskType: "agent_registry_snapshot",
      inputData: {},
      idempotencyScope: "consumer-inbox-lease-loss-restart-v1",
      idempotencyKey: "consumer-inbox-lease-loss-root-0001"
    });
    assert.equal(created.created, true);

    const outbox = connection.native.prepare(
      "SELECT dedupe_key FROM agent_task_outbox WHERE event_id = ?"
    ).get(created.eventId);
    const message = {
      eventId: created.eventId,
      taskId: created.task.id,
      idempotencyKey: outbox.dedupe_key,
      eventType: "agent_task_dispatch",
      payloadJson: JSON.stringify({
        version: 1,
        taskId: created.task.id,
        eventId: created.eventId
      })
    };

    // Simulate inbox lease renewal loss while the durable executor is active.
    // The consumer abort signal must reach the executor, which quarantines the
    // unknown handler outcome rather than returning the task to the retry queue.
    let renewalCalls = 0;
    const firstDelivery = queueMessage(message);
    const interruptedHandler = createAgentTaskQueueBatchHandler({
      db: connection.db,
      executeTask: createExecutor(connection.db),
      now: () => currentNow,
      inboxLeaseMs: 1000,
      retryDelaySeconds: 53,
      stores: {
        renewInbox: async () => {
          renewalCalls += 1;
          return false;
        }
      }
    });

    const interrupted = await interruptedHandler({ messages: [firstDelivery] });
    assert.deepEqual(interrupted, { received: 1, acknowledged: 0, retried: 1 });
    assert.deepEqual(firstDelivery.calls, [["retry", { delaySeconds: 53 }]]);
    assert.ok(renewalCalls >= 1);
    assert.equal(handlerInvocations, 1);

    const quarantinedTask = connection.native.prepare(
      "SELECT status, recovery_state, attempts, lease_token, lease_expires_at " +
      "FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(quarantinedTask.status, "failed");
    assert.equal(quarantinedTask.recovery_state, "awaiting_reconciliation");
    assert.equal(quarantinedTask.attempts, 1);
    assert.equal(quarantinedTask.lease_token, null);
    assert.equal(quarantinedTask.lease_expires_at, null);

    const interruptedInbox = connection.native.prepare(
      "SELECT state, attempt_count, lease_token FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(interruptedInbox.state, "processing");
    assert.equal(interruptedInbox.attempt_count, 1);
    assert.ok(interruptedInbox.lease_token);

    // Restart from the same file after the inbox lease expires. The durable task
    // remains quarantined, so redelivery may settle the inbox but cannot rerun it.
    connection.native.close();
    currentNow = new Date(Date.parse(currentNow) + 1001).toISOString();
    connection = openDatabase(databasePath);

    const restartedDelivery = queueMessage(message);
    const restartedHandler = createAgentTaskQueueBatchHandler({
      db: connection.db,
      executeTask: createExecutor(connection.db),
      now: () => currentNow,
      inboxLeaseMs: 1000,
      retryDelaySeconds: 53
    });
    const recovered = await restartedHandler({ messages: [restartedDelivery] });

    assert.deepEqual(recovered, { received: 1, acknowledged: 1, retried: 0 });
    assert.deepEqual(restartedDelivery.calls, ["ack"]);
    assert.equal(handlerInvocations, 1, "an ambiguous interrupted handler must never be replayed automatically");

    const finalTask = connection.native.prepare(
      "SELECT status, recovery_state, attempts FROM agent_tasks WHERE id = ?"
    ).get(created.task.id);
    assert.equal(finalTask.status, "failed");
    assert.equal(finalTask.recovery_state, "awaiting_reconciliation");
    assert.equal(finalTask.attempts, 1);

    const finalInbox = connection.native.prepare(
      "SELECT state, attempt_count, lease_token, lease_expires_at, outcome " +
      "FROM agent_task_queue_inbox WHERE event_id = ?"
    ).get(created.eventId);
    assert.equal(finalInbox.state, "processed");
    assert.equal(finalInbox.attempt_count, 2);
    assert.equal(finalInbox.lease_token, null);
    assert.equal(finalInbox.lease_expires_at, null);
    assert.equal(finalInbox.outcome, "task_not_queued");
  } finally {
    try { connection.native.close(); } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
