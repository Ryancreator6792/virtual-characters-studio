import test from "node:test";
import assert from "node:assert/strict";
import { createAgentTaskQueueBatchHandler } from "../src/agents/agent-task-queue-batch-handler.js";

const validMessage = Object.freeze({
  eventId: "evt_composition_test_001",
  taskId: 31,
  idempotencyKey: "task:31:dispatch:v1",
  eventType: "agent_task_dispatch",
  payloadJson: JSON.stringify({ version: 1, taskId: 31, eventId: "evt_composition_test_001" })
});

function queueMessage(body) {
  const calls = [];
  return {
    body,
    calls,
    ack: async () => { calls.push("ack"); },
    retry: async options => { calls.push(["retry", options]); }
  };
}

function dependencies(overrides = {}) {
  const calls = [];
  return {
    calls,
    db: { prepare() { throw new Error("unexpected direct database access"); } },
    executeTask: async identity => {
      calls.push(["execute", identity]);
      return { executed: true, task: { status: "completed" } };
    },
    stores: {
      loadTrustedDispatch: async identity => {
        calls.push(["load", identity]);
        return { taskId: 31, agentId: "system_observer" };
      },
      reserveInbox: async identity => {
        calls.push(["reserve", identity]);
        return { reserved: true, leaseToken: "f".repeat(48) };
      },
      completeInbox: async identity => {
        calls.push(["complete", identity]);
        return true;
      }
    },
    ...overrides
  };
}

test("composes trusted D1 dispatch, inbox reservation, execution and Queue ack", async () => {
  const d = dependencies();
  const handler = createAgentTaskQueueBatchHandler({
    ...d,
    now: () => "2026-12-19T15:00:00.000Z"
  });
  const message = queueMessage(validMessage);
  const result = await handler({ messages: [message] });

  assert.deepEqual(result, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(message.calls, ["ack"]);
  assert.deepEqual(d.calls.map(call => call[0]), ["load", "reserve", "execute", "complete"]);
  assert.equal(d.calls[2][1].taskId, 31);
  assert.equal(d.calls[2][1].agentId, "system_observer");
  assert.ok(d.calls[2][1].signal instanceof AbortSignal);
  assert.equal(d.calls[2][1].signal.aborted, false);
});

test("acknowledges a previously processed duplicate without executing again", async () => {
  const d = dependencies({
    stores: {
      loadTrustedDispatch: async () => ({ taskId: 31, agentId: "system_observer" }),
      reserveInbox: async () => ({ reserved: false, processed: true }),
      completeInbox: async () => { throw new Error("must not complete duplicate"); }
    }
  });
  const handler = createAgentTaskQueueBatchHandler(d);
  const message = queueMessage(validMessage);
  const result = await handler({ messages: [message] });

  assert.deepEqual(result, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(message.calls, ["ack"]);
  assert.equal(d.calls.some(call => call[0] === "execute"), false);
});

test("retries when the trusted inbox store is temporarily unavailable", async () => {
  const d = dependencies({
    stores: {
      loadTrustedDispatch: async () => { throw new Error("private database detail"); },
      reserveInbox: async () => { throw new Error("must not reserve"); },
      completeInbox: async () => { throw new Error("must not complete"); }
    }
  });
  const handler = createAgentTaskQueueBatchHandler({ ...d, retryDelaySeconds: 60 });
  const message = queueMessage(validMessage);
  const result = await handler({ messages: [message] });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(message.calls, [["retry", { delaySeconds: 60 }]]);
});

test("retries unknown task outcomes and does not complete the inbox", async () => {
  const d = dependencies({
    executeTask: async () => { throw new Error("private execution detail"); }
  });
  const handler = createAgentTaskQueueBatchHandler(d);
  const message = queueMessage(validMessage);
  const result = await handler({ messages: [message] });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(message.calls, [["retry", { delaySeconds: 30 }]]);
  assert.equal(d.calls.some(call => call[0] === "complete"), false);
});

test("rejects missing trusted D1 and execution dependencies at construction", () => {
  assert.throws(
    () => createAgentTaskQueueBatchHandler({
      db: {}, executeTask: async () => ({ executed: true })
    }),
    /valid D1 database/
  );
  assert.throws(
    () => createAgentTaskQueueBatchHandler({
      db: { prepare() {} }
    }),
    /trusted server-side executeTask/
  );
});

test("does not execute malformed transport envelopes", async () => {
  const d = dependencies();
  const handler = createAgentTaskQueueBatchHandler(d);
  const message = queueMessage({ ...validMessage, agentId: "publishing_manager" });
  const result = await handler({ messages: [message] });

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(message.calls, [["retry", { delaySeconds: 30 }]]);
  assert.equal(d.calls.length, 0);
});
