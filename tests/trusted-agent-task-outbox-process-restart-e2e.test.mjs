import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createAtomicIdempotentRootAgentTask } from "../src/agents/agent-task-root-create-store.js";
import { createNonprodAgentQueueOutboxDispatcher } from "../src/agents/agent-queue-nonprod-outbox-dispatcher.js";
import { createTrustedDurableQueueWorkerEventHandler } from "../src/agents/trusted-durable-queue-worker-event-handler.js";

const migrations = [
  fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8"),
  fs.readFileSync(new URL("../migrations/0007_durable_agent_task_queue_inbox.sql", import.meta.url), "utf8"),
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
