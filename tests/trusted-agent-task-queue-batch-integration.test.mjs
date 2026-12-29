import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  createTrustedAgentTaskQueueBatchHandler
} from "../src/agents/trusted-agent-task-queue-batch-handler.js";

import { createNonprodAgentQueueOutboxDispatcher } from "../src/agents/agent-queue-nonprod-outbox-dispatcher.js";
import { createAtomicIdempotentRootAgentTask } from "../src/agents/agent-task-root-create-store.js";

import {
  createTrustedDurableQueueWorkerEventHandler
} from "../src/agents/trusted-durable-queue-worker-event-handler.js";

const recoveryMigration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url),
  "utf8"
);
const inboxMigration = fs.readFileSync(
  new URL("../migrations/0007_durable_agent_task_queue_inbox.sql", import.meta.url),
  "utf8"
);
const inboxHeartbeatMigration = fs.readFileSync(
  new URL("../migrations/0019_monotonic_queue_inbox_heartbeats.sql", import.meta.url),
  "utf8"
);
const effectJournalMigration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);
const fixedNow = "2026-12-19T16:00:00.000Z";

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
  native.exec(recoveryMigration);
  native.exec(inboxMigration);
  native.exec(effectJournalMigration);
  native.exec(inboxHeartbeatMigration);
  return { native, db: new D1Adapter(native) };
}

function seedDispatch(native, {
  taskId = 1,
  eventId = "evt_trusted_integration_0001",
  idempotencyKey = "task:1:dispatch:v1",
  taskType = "episode_outline_draft",
  status = "queued"
} = {}) {
  native.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, input_data, status, priority, attempts, recovery_state)
    VALUES (?, 'system_observer', ?, '{}', ?, 5, 0, 'ready')
  `).run(taskId, taskType, status);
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
  return createTrustedAgentTaskQueueBatchHandler({
    db,
    env: {},
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 41
  });
}

test("keeps a queued task retryable after a terminal allowlist denial", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native);
  const handler = createHandler(db);
  const delivery = queueMessage(envelope);

  const result = await handler({ messages: [delivery] });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(delivery.calls, [["retry", { delaySeconds: 41 }]]);
  assert.equal(
    native.prepare("SELECT state, outcome FROM agent_task_queue_inbox WHERE event_id = ?")
      .get(envelope.eventId).state,
    "processing"
  );
  assert.equal(
    native.prepare("SELECT attempts FROM agent_tasks WHERE id = 1").get().attempts,
    0
  );
  native.close();
});

test("keeps redelivered non-terminal tasks retryable without claiming a second inbox lease", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native);
  const handler = createHandler(db);
  const first = queueMessage(envelope);
  const duplicate = queueMessage(envelope);

  await handler({ messages: [first] });
  const result = await handler({ messages: [duplicate] });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(duplicate.calls, [["retry", { delaySeconds: 41 }]]);
  assert.equal(
    native.prepare("SELECT attempt_count FROM agent_task_queue_inbox WHERE event_id = ?")
      .get(envelope.eventId).attempt_count,
    1
  );
  assert.equal(
    native.prepare("SELECT attempts FROM agent_tasks WHERE id = 1").get().attempts,
    0
  );
  native.close();
});

test("retries malformed envelopes and acknowledges untrusted dispatch references without reserving inbox rows", async () => {
  const { native, db } = setup();
  const valid = seedDispatch(native);
  const malformed = queueMessage({ ...valid, agentId: "publishing_manager" });
  const untrusted = queueMessage({
    ...valid,
    eventId: "evt_untrusted_dispatch_0002",
    idempotencyKey: "task:1:dispatch:v1",
    payloadJson: JSON.stringify({ version: 1, taskId: 1, eventId: "evt_untrusted_dispatch_0002" })
  });

  const result = await createHandler(db)({ messages: [malformed, untrusted] });

  assert.deepEqual(result, { received: 2, acknowledged: 1, retried: 1 });
  assert.deepEqual(malformed.calls, [["retry", { delaySeconds: 41 }]]);
  assert.deepEqual(untrusted.calls, ["ack"]);
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM agent_task_queue_inbox").get().count,
    0
  );
  native.close();
});

test("retries a trusted task that is not yet queued and preserves its inbox reservation", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, { status: "processing" });
  const delivery = queueMessage(envelope);

  const result = await createHandler(db)({ messages: [delivery] });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(delivery.calls, [["retry", { delaySeconds: 41 }]]);
  assert.equal(
    native.prepare("SELECT state FROM agent_task_queue_inbox WHERE event_id = ?")
      .get(envelope.eventId).state,
    "processing"
  );
  native.close();
});


test("runs an allowlisted task end-to-end through the Worker Queue event adapter", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  const delivery = queueMessage(envelope);
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });

  const result = await handleQueueBatch({ messages: [delivery] });

  assert.deepEqual(result, {
    received: 1,
    acknowledged: 1,
    retried: 0
  });
  assert.deepEqual(delivery.calls, ["ack"]);

  const task = native.prepare(
    "SELECT status, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(task.status, "completed");

  const output = JSON.parse(task.output_data);
  assert.ok(output.totalAgents > 0);
  assert.ok(Array.isArray(output.agents));
  assert.ok(output.agents.some(agent => agent.id === "system_observer"));

  const inbox = native.prepare(
    "SELECT state, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.outcome, "executed");
  native.close();
});


test("delivers a real D1 outbox event through the Nonprod publisher and trusted Worker consumer", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  const sent = [];
  const dispatcher = createNonprodAgentQueueOutboxDispatcher({
    env: {
      DB: db,
      AGENT_TASK_QUEUE: {
        async send(message) { sent.push(message); }
      }
    },
    clock: () => fixedNow
  });

  const publishResult = await dispatcher();
  assert.equal(publishResult.outcomes[0].reason, "delivered");
  assert.deepEqual(sent, [envelope]);

  const delivery = queueMessage(sent[0]);
  const duplicate = queueMessage(sent[0]);
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });

  const firstResult = await handleQueueBatch({ messages: [delivery] });
  const duplicateResult = await handleQueueBatch({ messages: [duplicate] });

  assert.deepEqual(firstResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(duplicateResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(delivery.calls, ["ack"]);
  assert.deepEqual(duplicate.calls, ["ack"]);

  const outbox = native.prepare(
    "SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(outbox.delivery_state, "delivered");
  assert.equal(outbox.attempt_count, 1);

  const task = native.prepare(
    "SELECT status, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(task.status, "completed");
  const output = JSON.parse(task.output_data);
  assert.ok(Array.isArray(output.agents));
  assert.ok(output.agents.some(agent => agent.id === "system_observer"));

  const inbox = native.prepare(
    "SELECT state, outcome, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.outcome, "executed");
  assert.equal(inbox.attempt_count, 1);
  native.close();
});

test("recovers a failed Queue send through bounded outbox retry before successful delivery", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  let currentNow = fixedNow;
  let sendAttempts = 0;
  const sent = [];
  const dispatcher = createNonprodAgentQueueOutboxDispatcher({
    env: {
      DB: db,
      AGENT_TASK_QUEUE: {
        async send(message) {
          sendAttempts += 1;
          if (sendAttempts === 1) throw new Error("simulated transport failure");
          sent.push(message);
        }
      }
    },
    clock: () => currentNow,
    retryRandom: () => 0.999999
  });

  const failed = await dispatcher();
  assert.equal(failed.outcomes[0].reason, "retry_scheduled");
  assert.equal(failed.outcomes[1].reason, "no_due_event");
  assert.equal(sent.length, 0);

  const pending = native.prepare(
    "SELECT delivery_state, attempt_count, available_at FROM agent_task_outbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(pending.delivery_state, "pending");
  assert.equal(pending.attempt_count, 1);
  assert.equal(pending.available_at, "2026-12-19T16:00:29.000Z");

  currentNow = "2026-12-19T16:00:29.000Z";
  const recovered = await dispatcher();
  assert.equal(recovered.outcomes[0].reason, "delivered");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], envelope);

  const finalOutbox = native.prepare(
    "SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(finalOutbox.delivery_state, "delivered");
  assert.equal(finalOutbox.attempt_count, 2);
  native.close();
});


test("creates a real root task, publishes its outbox row and deduplicates Queue redelivery", async () => {
  const { native, db } = setup();
  const created = await createAtomicIdempotentRootAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "system_observer",
    taskType: "agent_registry_snapshot",
    inputData: {},
    idempotencyScope: "integration-owner-api-v1",
    idempotencyKey: "root-outbox-end-to-end-0001"
  });
  assert.equal(created.created, true);
  assert.equal(native.prepare("SELECT COUNT(*) AS count FROM agent_task_events WHERE task_id = ?").get(created.task.id).count, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS count FROM agent_task_outbox WHERE task_id = ?").get(created.task.id).count, 1);

  native.prepare("UPDATE agent_task_outbox SET available_at = ? WHERE event_id = ?")
    .run(fixedNow, created.eventId);

  const sent = [];
  const dispatch = createNonprodAgentQueueOutboxDispatcher({
    env: {
      DB: db,
      AGENT_TASK_QUEUE: { async send(message) { sent.push(message); } }
    },
    clock: () => fixedNow
  });
  const publish = await dispatch();
  assert.equal(publish.outcomes[0].reason, "delivered");
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(sent[0].payloadJson), {
    version: 1, taskId: created.task.id, eventId: created.eventId
  });

  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });
  const first = queueMessage(sent[0]);
  const duplicate = queueMessage(sent[0]);
  const firstResult = await handleQueueBatch({ messages: [first] });
  const duplicateResult = await handleQueueBatch({ messages: [duplicate] });

  assert.deepEqual(firstResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(duplicateResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(first.calls, ["ack"]);
  assert.deepEqual(duplicate.calls, ["ack"]);

  const task = native.prepare("SELECT status, output_data FROM agent_tasks WHERE id = ?").get(created.task.id);
  assert.equal(task.status, "completed");
  assert.ok(JSON.parse(task.output_data).totalAgents > 0);
  const inbox = native.prepare("SELECT state, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?").get(created.eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.attempt_count, 1);
  const outbox = native.prepare("SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = ?").get(created.eventId);
  assert.equal(outbox.delivery_state, "delivered");
  assert.equal(outbox.attempt_count, 1);
  native.close();
});


test("recovers ambiguous accepted Queue publish and deduplicates the repeated delivery", async () => {
  const { native, db } = setup();
  const created = await createAtomicIdempotentRootAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "system_observer",
    taskType: "agent_registry_snapshot",
    inputData: {},
    idempotencyScope: "integration-owner-api-v1",
    idempotencyKey: "root-outbox-ambiguous-accept-0001"
  });
  native.prepare("UPDATE agent_task_outbox SET available_at = ? WHERE event_id = ?")
    .run(fixedNow, created.eventId);

  let currentNow = fixedNow;
  let sendAttempts = 0;
  const accepted = [];
  const dispatcher = createNonprodAgentQueueOutboxDispatcher({
    env: {
      DB: db,
      AGENT_TASK_QUEUE: {
        async send(message) {
          sendAttempts += 1;
          accepted.push(message);
          if (sendAttempts === 1) {
            // Simulate Queue acceptance followed by a lost transport response.
            throw new Error("transport response lost after acceptance");
          }
        }
      }
    },
    clock: () => currentNow
  });

  const ambiguous = await dispatcher();
  assert.equal(ambiguous.outcomes[0].reason, "retry_scheduled");
  assert.equal(accepted.length, 1);
  const retryAt = native.prepare(
    "SELECT available_at, delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = ?"
  ).get(created.eventId);
  assert.equal(retryAt.delivery_state, "pending");
  assert.equal(retryAt.attempt_count, 1);

  currentNow = retryAt.available_at;
  const recovered = await dispatcher();
  assert.equal(recovered.outcomes[0].reason, "delivered");
  assert.equal(accepted.length, 2);
  assert.deepEqual(accepted[1], accepted[0]);
  assert.equal(accepted[1].eventId, created.eventId);
  const persistedDedupeKey = native.prepare(
    "SELECT dedupe_key FROM agent_task_outbox WHERE event_id = ?"
  ).get(created.eventId).dedupe_key;
  assert.equal(accepted[1].idempotencyKey, persistedDedupeKey);

  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => currentNow,
    now: () => currentNow,
    retryDelaySeconds: 43
  });
  const first = queueMessage(accepted[0]);
  const redelivery = queueMessage(accepted[1]);
  const firstResult = await handleQueueBatch({ messages: [first] });
  const duplicateResult = await handleQueueBatch({ messages: [redelivery] });
  assert.deepEqual(firstResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(duplicateResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(first.calls, ["ack"]);
  assert.deepEqual(redelivery.calls, ["ack"]);

  const task = native.prepare("SELECT status, output_data FROM agent_tasks WHERE id = ?")
    .get(created.task.id);
  assert.equal(task.status, "completed");
  assert.ok(JSON.parse(task.output_data).totalAgents > 0);
  const inbox = native.prepare(
    "SELECT state, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(created.eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.attempt_count, 1);
  const outbox = native.prepare(
    "SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = ?"
  ).get(created.eventId);
  assert.equal(outbox.delivery_state, "delivered");
  assert.equal(outbox.attempt_count, 2);
  native.close();
});

test("routes a committed owner manual-resume outbox event through the existing relay and deduplicates redelivery", async () => {
  const { native, db } = setup();
  const taskId = 501;
  const eventId = "evt_manual_resume_0001";
  const authorizationId = "manual-resume-auth-integration-0001";
  const idempotencyKey = "owner-manual-resume-v1:" + eventId;
  const payloadJson = JSON.stringify({ version: 1, taskId, eventId });

  native.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, input_data, status, priority, attempts, recovery_state)
    VALUES (?, 'system_observer', 'agent_registry_snapshot', '{}', 'queued', 5, 0, 'ready')
  `).run(taskId);
  native.prepare(`
    INSERT INTO agent_task_events
      (event_id, task_id, event_type, correlation_id, details_json, created_at)
    VALUES (?, ?, 'owner_manual_resume_committed', ?, ?, ?)
  `).run(
    eventId,
    taskId,
    authorizationId,
    JSON.stringify({
      version: 1,
      authorizationId,
      transition: "failed_awaiting_reconciliation_to_queued_ready"
    }),
    fixedNow
  );
  native.prepare(`
    INSERT INTO agent_task_outbox
      (event_id, task_id, dedupe_key, event_type, payload_json, available_at)
    VALUES (?, ?, ?, 'agent_task_dispatch', ?, ?)
  `).run(eventId, taskId, idempotencyKey, payloadJson, fixedNow);

  const sent = [];
  const dispatcher = createNonprodAgentQueueOutboxDispatcher({
    env: {
      DB: db,
      AGENT_TASK_QUEUE: {
        async send(message) { sent.push(message); }
      }
    },
    clock: () => fixedNow
  });

  const publishResult = await dispatcher();
  assert.equal(publishResult.outcomes[0].reason, "delivered");
  assert.deepEqual(sent, [{
    eventId,
    taskId,
    idempotencyKey,
    eventType: "agent_task_dispatch",
    payloadJson
  }]);

  const delivery = queueMessage(sent[0]);
  const duplicate = queueMessage(sent[0]);
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });

  const firstResult = await handleQueueBatch({ messages: [delivery] });
  const duplicateResult = await handleQueueBatch({ messages: [duplicate] });

  assert.deepEqual(firstResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(duplicateResult, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(delivery.calls, ["ack"]);
  assert.deepEqual(duplicate.calls, ["ack"]);

  const lifecycle = native.prepare(`
    SELECT COUNT(*) AS count
    FROM agent_task_events
    WHERE event_id = ? AND event_type = 'owner_manual_resume_committed'
      AND correlation_id = ?
  `).get(eventId, authorizationId);
  assert.equal(lifecycle.count, 1);

  const outbox = native.prepare(`
    SELECT delivery_state, attempt_count, dedupe_key
    FROM agent_task_outbox WHERE event_id = ?
  `).get(eventId);
  assert.equal(outbox.delivery_state, "delivered");
  assert.equal(outbox.attempt_count, 1);
  assert.equal(outbox.dedupe_key, idempotencyKey);

  const task = native.prepare(
    "SELECT status, output_data FROM agent_tasks WHERE id = ?"
  ).get(taskId);
  assert.equal(task.status, "completed");
  const output = JSON.parse(task.output_data);
  assert.ok(Array.isArray(output.agents));
  assert.ok(output.agents.some(agent => agent.id === "system_observer"));

  const inbox = native.prepare(`
    SELECT state, outcome, attempt_count
    FROM agent_task_queue_inbox WHERE event_id = ?
  `).get(eventId);
  assert.equal(inbox.state, "processed");
  assert.equal(inbox.outcome, "executed");
  assert.equal(inbox.attempt_count, 1);
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM agent_task_queue_inbox WHERE idempotency_key = ?")
      .get(idempotencyKey).count,
    1
  );
  native.close();
});


test("Worker Queue adapter retries an interrupted inbox reservation and reclaims it after lease expiry", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  let currentNow = fixedNow;
  let failNextTaskClaim = true;
  const faultingDb = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...values) {
          statement.bind(...values);
          return this;
        },
        first() {
          return statement.first();
        },
        async run() {
          if (
            failNextTaskClaim &&
            sql.trimStart().startsWith("UPDATE agent_tasks") && sql.includes("status = 'processing'")
          ) {
            failNextTaskClaim = false;
            throw new Error("simulated Worker interruption during durable task claim");
          }
          return statement.run();
        }
      };
    }
  };
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: faultingDb },
    clock: () => currentNow,
    now: () => currentNow,
    inboxLeaseMs: 1000,
    retryDelaySeconds: 43
  });

  const interruptedDelivery = queueMessage(envelope);
  const interruptedResult = await handleQueueBatch({
    messages: [interruptedDelivery]
  });
  assert.deepEqual(interruptedResult, {
    received: 1,
    acknowledged: 0,
    retried: 1
  });
  assert.deepEqual(interruptedDelivery.calls, [["retry", { delaySeconds: 43 }]]);

  const interruptedTask = native.prepare(
    "SELECT status, attempts, lease_token FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(interruptedTask.status, "queued");
  assert.equal(interruptedTask.attempts, 0);
  assert.equal(interruptedTask.lease_token, null);

  const reservedInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, lease_expires_at FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(reservedInbox.state, "processing");
  assert.equal(reservedInbox.attempt_count, 1);
  assert.ok(reservedInbox.lease_token);
  assert.equal(reservedInbox.lease_expires_at, "2026-12-19T16:00:01.000Z");

  currentNow = "2026-12-19T16:00:01.001Z";
  const recoveredDelivery = queueMessage(envelope);
  const recoveredResult = await handleQueueBatch({
    messages: [recoveredDelivery]
  });
  assert.deepEqual(recoveredResult, {
    received: 1,
    acknowledged: 1,
    retried: 0
  });
  assert.deepEqual(recoveredDelivery.calls, ["ack"]);

  const finalTask = native.prepare(
    "SELECT status, attempts, lease_token, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(finalTask.status, "completed");
  assert.equal(finalTask.attempts, 1);
  assert.equal(finalTask.lease_token, null);
  assert.ok(JSON.parse(finalTask.output_data).totalAgents > 0);

  const finalInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(finalInbox.state, "processed");
  assert.equal(finalInbox.attempt_count, 2);
  assert.equal(finalInbox.lease_token, null);
  assert.equal(finalInbox.outcome, "executed");
  native.close();
});


test("recovers a completed durable task when Inbox completion persistence fails", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  let currentNow = fixedNow;
  let failInboxCompletion = true;
  const faultingDb = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...values) {
          statement.bind(...values);
          return this;
        },
        first() {
          return statement.first();
        },
        async run() {
          if (
            failInboxCompletion &&
            /UPDATE\s+agent_task_queue_inbox\s+SET\s+state\s*=\s*'processed'/i.test(sql)
          ) {
            failInboxCompletion = false;
            throw new Error("simulated interruption after durable task completion");
          }
          return statement.run();
        }
      };
    },
    async batch(statements) {
      return db.batch(statements);
    }
  };
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: faultingDb },
    clock: () => currentNow,
    now: () => currentNow,
    inboxLeaseMs: 1000,
    retryDelaySeconds: 43
  });

  const firstDelivery = queueMessage(envelope);
  const firstResult = await handleQueueBatch({ messages: [firstDelivery] });
  assert.deepEqual(firstResult, {
    received: 1,
    acknowledged: 0,
    retried: 1
  });
  assert.deepEqual(firstDelivery.calls, [["retry", { delaySeconds: 43 }]]);

  const completedTask = native.prepare(
    "SELECT status, attempts, lease_token, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(completedTask.status, "completed");
  assert.equal(completedTask.attempts, 1);
  assert.equal(completedTask.lease_token, null);
  assert.ok(JSON.parse(completedTask.output_data).totalAgents > 0);

  const pendingInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, lease_expires_at FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(pendingInbox.state, "processing");
  assert.equal(pendingInbox.attempt_count, 1);
  assert.ok(pendingInbox.lease_token);
  assert.equal(pendingInbox.lease_expires_at, "2026-12-19T16:00:01.000Z");

  currentNow = "2026-12-19T16:00:01.001Z";
  const redelivery = queueMessage(envelope);
  const recoveredResult = await handleQueueBatch({ messages: [redelivery] });
  assert.deepEqual(recoveredResult, {
    received: 1,
    acknowledged: 1,
    retried: 0
  });
  assert.deepEqual(redelivery.calls, ["ack"]);

  const finalTask = native.prepare(
    "SELECT status, attempts, lease_token, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(finalTask.status, "completed");
  assert.equal(finalTask.attempts, 1);
  assert.equal(finalTask.lease_token, null);
  assert.deepEqual(finalTask.output_data, completedTask.output_data);

  const finalInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(finalInbox.state, "processed");
  assert.equal(finalInbox.attempt_count, 2);
  assert.equal(finalInbox.lease_token, null);
  assert.equal(finalInbox.outcome, "task_not_queued");
  native.close();
});


test("acknowledges Queue redelivery when Inbox completion committed but its response was lost", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  let loseInboxCompletionResponse = true;
  const ambiguousDb = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...values) {
          statement.bind(...values);
          return this;
        },
        first() {
          return statement.first();
        },
        async run() {
          const isInboxCompletion =
            /UPDATE\s+agent_task_queue_inbox\s+SET\s+state\s*=\s*'processed'/i.test(sql);
          const result = await statement.run();
          if (loseInboxCompletionResponse && isInboxCompletion) {
            loseInboxCompletionResponse = false;
            throw new Error("simulated lost D1 response after Inbox completion commit");
          }
          return result;
        }
      };
    }
  };
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: ambiguousDb },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });

  const firstDelivery = queueMessage(envelope);
  const firstResult = await handleQueueBatch({ messages: [firstDelivery] });
  assert.deepEqual(firstResult, {
    received: 1,
    acknowledged: 0,
    retried: 1
  });
  assert.deepEqual(firstDelivery.calls, [["retry", { delaySeconds: 43 }]]);

  const committedInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(committedInbox.state, "processed");
  assert.equal(committedInbox.attempt_count, 1);
  assert.equal(committedInbox.lease_token, null);
  assert.equal(committedInbox.outcome, "executed");

  const completedTask = native.prepare(
    "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(completedTask.status, "completed");
  assert.equal(completedTask.attempts, 1);
  assert.ok(JSON.parse(completedTask.output_data).totalAgents > 0);

  const redelivery = queueMessage(envelope);
  const recoveredResult = await handleQueueBatch({ messages: [redelivery] });
  assert.deepEqual(recoveredResult, {
    received: 1,
    acknowledged: 1,
    retried: 0
  });
  assert.deepEqual(redelivery.calls, ["ack"]);

  const finalTask = native.prepare(
    "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(finalTask.status, "completed");
  assert.equal(finalTask.attempts, 1);
  assert.deepEqual(finalTask.output_data, completedTask.output_data);

  const finalInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(finalInbox.state, "processed");
  assert.equal(finalInbox.attempt_count, 1);
  assert.equal(finalInbox.lease_token, null);
  assert.equal(finalInbox.outcome, "executed");
  native.close();
});

test("redelivers a durably processed task when Queue ack fails", async () => {
  const { native, db } = setup();
  const envelope = seedDispatch(native, {
    taskType: "agent_registry_snapshot"
  });
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => fixedNow,
    now: () => fixedNow,
    retryDelaySeconds: 43
  });

  const firstDelivery = queueMessage(envelope);
  firstDelivery.ack = async () => {
    firstDelivery.calls.push("ack");
    throw new Error("simulated Queue acknowledgement failure");
  };

  await assert.rejects(
    handleQueueBatch({ messages: [firstDelivery] }),
    /simulated Queue acknowledgement failure/
  );
  assert.deepEqual(firstDelivery.calls, ["ack"]);

  const completedTask = native.prepare(
    "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(completedTask.status, "completed");
  assert.equal(completedTask.attempts, 1);
  assert.ok(JSON.parse(completedTask.output_data).totalAgents > 0);

  const processedInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(processedInbox.state, "processed");
  assert.equal(processedInbox.attempt_count, 1);
  assert.equal(processedInbox.lease_token, null);
  assert.equal(processedInbox.outcome, "executed");

  const redelivery = queueMessage(envelope);
  const recoveredResult = await handleQueueBatch({ messages: [redelivery] });
  assert.deepEqual(recoveredResult, {
    received: 1,
    acknowledged: 1,
    retried: 0
  });
  assert.deepEqual(redelivery.calls, ["ack"]);

  const finalTask = native.prepare(
    "SELECT status, attempts, output_data FROM agent_tasks WHERE id = ?"
  ).get(envelope.taskId);
  assert.equal(finalTask.status, "completed");
  assert.equal(finalTask.attempts, 1);
  assert.deepEqual(finalTask.output_data, completedTask.output_data);

  const finalInbox = native.prepare(
    "SELECT state, attempt_count, lease_token, outcome FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(envelope.eventId);
  assert.equal(finalInbox.state, "processed");
  assert.equal(finalInbox.attempt_count, 1);
  assert.equal(finalInbox.lease_token, null);
  assert.equal(finalInbox.outcome, "executed");
  native.close();
});
