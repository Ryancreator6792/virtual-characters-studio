import test from "node:test";
import assert from "node:assert/strict";

import {
  createTrustedDurableQueueTaskExecutor
} from "../src/agents/agent-task-runner.js";

function emptyDb() {
  return {
    prepare() {
      return {
        bind() {
          return this;
        },
        async first() {
          return null;
        }
      };
    }
  };
}

test("trusted Queue executor is a closure over the private observer allowlist", async () => {
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db: emptyDb(),
    env: {},
    clock: () => "2026-12-19T12:00:00.000Z"
  });

  assert.equal(typeof executeTask, "function");
  const result = await executeTask({
    taskId: 1,
    agentId: "system_observer"
  });
  assert.equal(result.executed, false);
  assert.equal(result.reason, "task_not_found");
});

test("trusted Queue executor rejects malformed task identities before loading", async () => {
  let reads = 0;
  const db = {
    prepare() {
      reads += 1;
      return { bind() { return this; }, async first() { return null; } };
    }
  };
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db,
    clock: () => "2026-12-19T12:00:00.000Z"
  });

  await assert.rejects(
    executeTask({ taskId: 0, agentId: "system_observer" }),
    /valid taskId/
  );
  await assert.rejects(
    executeTask({ taskId: 1, agentId: " " }),
    /valid agentId/
  );
  assert.equal(reads, 0);
});

test("trusted Queue executor fails closed when its clock is invalid", async () => {
  let reads = 0;
  const db = {
    prepare() {
      reads += 1;
      return { bind() { return this; }, async first() { return null; } };
    }
  };
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db,
    clock: () => "not-a-timestamp"
  });

  await assert.rejects(
    executeTask({ taskId: 1, agentId: "system_observer" }),
    /trusted clock/
  );
  assert.equal(reads, 0);
});
