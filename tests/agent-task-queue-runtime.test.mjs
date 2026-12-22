import test from "node:test";
import assert from "node:assert/strict";
import { processAgentTaskQueueBatch } from "../src/agents/agent-task-queue-runtime.js";

function delivery(body) {
  const calls = [];
  return {
    body,
    calls,
    ack: async () => { calls.push(["ack"]); },
    retry: async options => { calls.push(["retry", options]); }
  };
}

test("acknowledges only messages with an explicit acknowledged result", async () => {
  const first = delivery({ eventId: "evt_1" });
  const second = delivery({ eventId: "evt_2" });
  const result = await processAgentTaskQueueBatch({
    batch: { messages: [first, second] },
    consumeMessage: async body => ({ acknowledged: body.eventId === "evt_1" })
  });

  assert.deepEqual(result, { received: 2, acknowledged: 1, retried: 1 });
  assert.deepEqual(first.calls, [["ack"]]);
  assert.deepEqual(second.calls, [["retry", { delaySeconds: 30 }]]);
});

test("retries a message when the consumer reports an unknown outcome", async () => {
  const item = delivery({ eventId: "evt_unknown" });
  const result = await processAgentTaskQueueBatch({
    batch: { messages: [item] },
    consumeMessage: async () => ({ acknowledged: false, reason: "execution_outcome_unknown" }),
    retryDelaySeconds: 45
  });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(item.calls, [["retry", { delaySeconds: 45 }]]);
});

test("retries a message when the consumer throws", async () => {
  const item = delivery({ eventId: "evt_throw" });
  const result = await processAgentTaskQueueBatch({
    batch: { messages: [item] },
    consumeMessage: async () => { throw new Error("private execution detail"); }
  });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(item.calls, [["retry", { delaySeconds: 30 }]]);
});

test("processes each message independently after a retryable outcome", async () => {
  const items = [delivery(1), delivery(2), delivery(3)];
  const result = await processAgentTaskQueueBatch({
    batch: { messages: items },
    consumeMessage: async body => ({ acknowledged: body !== 2 })
  });

  assert.deepEqual(result, { received: 3, acknowledged: 2, retried: 1 });
  assert.deepEqual(items.map(item => item.calls[0][0]), ["ack", "retry", "ack"]);
});

test("validates every delivery before acknowledging or retrying any message", async () => {
  const valid = delivery("valid");
  const invalid = { body: "invalid", ack() {} };
  await assert.rejects(
    processAgentTaskQueueBatch({
      batch: { messages: [valid, invalid] },
      consumeMessage: async () => ({ acknowledged: true })
    }),
    /ack and retry/
  );
  assert.deepEqual(valid.calls, []);
});

test("rejects invalid batch, consumer, and retry delay configuration", async () => {
  await assert.rejects(
    processAgentTaskQueueBatch({ batch: {}, consumeMessage: async () => ({ acknowledged: true }) }),
    /messages array/
  );
  await assert.rejects(
    processAgentTaskQueueBatch({ batch: { messages: [] } }),
    /consumeMessage/
  );
  await assert.rejects(
    processAgentTaskQueueBatch({
      batch: { messages: [] },
      consumeMessage: async () => ({ acknowledged: true }),
      retryDelaySeconds: 43_201
    }),
    /between 1 and 43200/
  );
});
