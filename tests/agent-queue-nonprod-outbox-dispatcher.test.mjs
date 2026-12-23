import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { createCloudflareAgentQueueOutboxPublisher } from "../src/agents/cloudflare-agent-queue-outbox-publisher.js";
import { createNonprodAgentQueueOutboxDispatcher } from "../src/agents/agent-queue-nonprod-outbox-dispatcher.js";

const validEnvelope = Object.freeze({
  eventId: "event-0000000000001",
  taskId: 7,
  idempotencyKey: "task-7-dispatch",
  eventType: "agent_task_dispatch",
  payloadJson: JSON.stringify({ version: 1, taskId: 7, eventId: "event-0000000000001" })
});

test("Queue publisher validates the exact envelope before send", async () => {
  const sent = [];
  const publish = createCloudflareAgentQueueOutboxPublisher({
    queue: { async send(message) { sent.push(message); } }
  });
  await publish(validEnvelope);
  assert.deepEqual(sent, [validEnvelope]);
  await assert.rejects(() => publish({ ...validEnvelope, unexpected: true }));
  assert.equal(sent.length, 1);
});

test("Queue publisher fails closed without a producer binding", () => {
  assert.throws(() => createCloudflareAgentQueueOutboxPublisher({ queue: {} }));
});

test("Nonprod dispatcher processes a bounded batch and stops when empty", async () => {
  const calls = [];
  let count = 0;
  const queue = { async send(message) { calls.push(message); } };
  const dispatch = async options => {
    count += 1;
    assert.equal(typeof options.publish, "function");
    assert.equal(options.maxAttempts, 8);
    if (count === 3) return { dispatched: false, reason: "no_due_event" };
    await options.publish(validEnvelope);
    return { dispatched: true, acknowledged: true, reason: "delivered" };
  };
  const run = createNonprodAgentQueueOutboxDispatcher({
    env: { DB: { prepare() {} }, AGENT_TASK_QUEUE: queue },
    dispatch,
    clock: () => "2026-12-20T12:00:00.000Z",
    maxBatchSize: 10
  });
  const result = await run();
  assert.equal(result.processed, 3);
  assert.equal(calls.length, 2);
});

test("Nonprod dispatcher rejects missing or invalid bindings and unbounded batches", () => {
  assert.throws(() => createNonprodAgentQueueOutboxDispatcher({ env: {} }));
  assert.throws(() => createNonprodAgentQueueOutboxDispatcher({
    env: { DB: { prepare() {} }, AGENT_TASK_QUEUE: {} }
  }));
  assert.throws(() => createNonprodAgentQueueOutboxDispatcher({
    env: { DB: { prepare() {} }, AGENT_TASK_QUEUE: { send() {} } },
    maxBatchSize: 11
  }));
});

test("retry backoff applies deterministic equal jitter within the exponential bounds", async () => {
  const delays = [];
  const dispatch = async options => {
    const retryAt = await options.retryAt({
      attemptCount: 1,
      eventId: "event-jitter",
      now: "2026-12-20T12:00:00.000Z"
    });
    delays.push(Date.parse(retryAt) - Date.parse("2026-12-20T12:00:00.000Z"));
    return { dispatched: false, reason: "no_due_event" };
  };
  const run = createNonprodAgentQueueOutboxDispatcher({
    env: { DB: { prepare() {} }, AGENT_TASK_QUEUE: { async send() {} } },
    dispatch,
    clock: () => "2026-12-20T12:00:00.000Z",
    retryRandom: () => 0.25
  });
  await run();
  assert.deepEqual(delays, [18_000]);
});

test("retry jitter is bounded, advances exponentially, and caps at 15 minutes", async () => {
  const cases = [
    { attemptCount: 1, random: 0, expected: 15_000 },
    { attemptCount: 2, random: 0.5, expected: 45_000 },
    { attemptCount: 8, random: 0.99, expected: 900_000 }
  ];
  for (const item of cases) {
    let actual;
    const run = createNonprodAgentQueueOutboxDispatcher({
      env: { DB: { prepare() {} }, AGENT_TASK_QUEUE: { async send() {} } },
      dispatch: async options => {
        actual = await options.retryAt({
          attemptCount: item.attemptCount,
          eventId: "event-jitter",
          now: "2026-12-20T12:00:00.000Z"
        });
        return { dispatched: false, reason: "no_due_event" };
      },
      clock: () => "2026-12-20T12:00:00.000Z",
      retryRandom: () => item.random
    });
    await run();
    assert.equal(Date.parse(actual) - Date.parse("2026-12-20T12:00:00.000Z"), item.expected);
  }
});

test("invalid retry jitter fails closed instead of scheduling an unsafe retry", async () => {
  const run = createNonprodAgentQueueOutboxDispatcher({
    env: { DB: { prepare() {} }, AGENT_TASK_QUEUE: { async send() {} } },
    dispatch: async options => {
      await assert.rejects(() => options.retryAt({
        attemptCount: 1,
        eventId: "event-jitter",
        now: "2026-12-20T12:00:00.000Z"
      }), /jitter source/);
      return { dispatched: false, reason: "retry_policy_unavailable" };
    },
    clock: () => "2026-12-20T12:00:00.000Z",
    retryRandom: () => 1
  });
  const result = await run();
  assert.equal(result.outcomes[0].reason, "retry_policy_unavailable");
});

test("Wrangler config targets only the exact Nonprod D1 and Queue producer", () => {
  const config = JSON.parse(fs.readFileSync(new URL("../wrangler.agent-queue-nonprod-outbox-worker.jsonc", import.meta.url), "utf8"));
  assert.equal(config.name, "vcs-agent-queue-outbox-nonprod");
  assert.equal(config.account_id, "a1e4daaab4f7530b73066d440323d390");
  assert.equal(config.d1_databases[0].database_name, "vcs-agent-queue-nonprod");
  assert.equal(config.d1_databases[0].database_id, "436b1bbd-a360-40f4-9777-eb7c550e0c61");
  assert.deepEqual(config.queues.producers, [{
    binding: "AGENT_TASK_QUEUE",
    queue: "vcs-agent-task-dispatch-nonprod"
  }]);
  assert.deepEqual(config.triggers.crons, ["* * * * *"]);
  assert.equal(config.workers_dev, undefined);
  assert.equal(config.routes, undefined);
  assert.equal(config.ai, undefined);
  assert.equal(config.r2_buckets, undefined);
});
