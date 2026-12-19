import test from "node:test";
import assert from "node:assert/strict";

import {
  createTrustedAgentTaskQueueBatchHandler
} from "../src/agents/trusted-agent-task-queue-batch-handler.js";

function emptyDb() {
  return {
    prepare() {
      throw new Error("D1 must not be accessed during handler construction.");
    }
  };
}

test("constructs a batch handler without accessing D1 or executing tasks", () => {
  let clockCalls = 0;
  const handler = createTrustedAgentTaskQueueBatchHandler({
    db: emptyDb(),
    env: {},
    clock: () => {
      clockCalls += 1;
      return "2026-12-19T12:00:00.000Z";
    }
  });

  assert.equal(typeof handler, "function");
  assert.equal(clockCalls, 0);
});

test("requires a valid D1 database at construction", () => {
  assert.throws(
    () => createTrustedAgentTaskQueueBatchHandler({ db: {}, env: {} }),
    /valid D1 database/
  );
});

test("requires a trusted clock function at construction", () => {
  assert.throws(
    () => createTrustedAgentTaskQueueBatchHandler({
      db: emptyDb(),
      env: {},
      clock: "not-a-function"
    }),
    /trusted clock/
  );
});

test("does not accept caller-provided execution authority", () => {
  let callerExecutorCalls = 0;
  const handler = createTrustedAgentTaskQueueBatchHandler({
    db: emptyDb(),
    env: {},
    executeTask: async () => {
      callerExecutorCalls += 1;
      return { executed: true };
    }
  });

  assert.equal(typeof handler, "function");
  assert.equal(callerExecutorCalls, 0);
});
