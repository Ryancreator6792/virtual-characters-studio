import test from "node:test";
import assert from "node:assert/strict";

import {
  createTrustedDurableQueueWorkerEventHandler
} from "../src/agents/trusted-durable-queue-worker-event-handler.js";

function createCountingDatabase() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push(sql);
      throw new Error("Unexpected D1 access in this test.");
    }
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

test("fails closed when the Worker D1 binding is missing", () => {
  assert.throws(
    () => createTrustedDurableQueueWorkerEventHandler({ env: {} }),
    /valid Worker env\.DB D1 binding/
  );
  assert.throws(
    () => createTrustedDurableQueueWorkerEventHandler({ env: { DB: {} } }),
    /valid Worker env\.DB D1 binding/
  );
});

test("constructs the Worker adapter without reading or mutating D1", () => {
  const db = createCountingDatabase();

  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    clock: () => "2026-12-19T16:00:00.000Z",
    now: () => "2026-12-19T16:00:00.000Z"
  });

  assert.equal(typeof handleQueueBatch, "function");
  assert.deepEqual(db.calls, []);
});

test("retries malformed poison messages so configured Queue retry exhaustion can preserve them in the DLQ", async () => {
  const db = createCountingDatabase();
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db },
    retryDelaySeconds: 37
  });
  const malformed = queueMessage({ unexpected: true });

  assert.deepEqual(db.calls, []);

  const result = await handleQueueBatch({ messages: [malformed] });

  assert.deepEqual(result, {
    received: 1,
    acknowledged: 0,
    retried: 1
  });
  assert.deepEqual(malformed.calls, [["retry", { delaySeconds: 37 }]]);
  assert.deepEqual(db.calls, []);
});

test("rejects invalid batch shape before attempting any D1 operation", async () => {
  const db = createCountingDatabase();
  const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({
    env: { DB: db }
  });

  await assert.rejects(
    () => handleQueueBatch({ messages: "not-an-array" }),
    /valid Queue batch/
  );
  assert.deepEqual(db.calls, []);
});
