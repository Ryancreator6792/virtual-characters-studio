import test from "node:test";
import assert from "node:assert/strict";
import { consumeAgentTaskQueueMessage } from "../src/agents/agent-task-queue-consumer.js";

const message = {
  eventId: "evt_consumer_test_0001", taskId: 12,
  idempotencyKey: "task:12:dispatch:v1", eventType: "agent_task_dispatch",
  payloadJson: JSON.stringify({ version: 1, taskId: 12, eventId: "evt_consumer_test_0001" })
};
function deps(overrides = {}) {
  const calls = [];
  return {
    calls,
    loadTrustedDispatch: async identity => {
      calls.push(["load", identity]);
      return { taskId: 12, agentId: "system_observer" };
    },
    reserveInbox: async identity => {
      calls.push(["reserve", identity]);
      return { reserved: true, leaseToken: "a".repeat(48) };
    },
    renewInbox: async identity => { calls.push(["renew", identity]); return true; },
    completeInbox: async identity => { calls.push(["complete", identity]); return true; },
    executeTask: async identity => {
      calls.push(["execute", identity]);
      return { executed: true, task: { status: "completed" } };
    },
    ...overrides
  };
}
test("reloads trusted task identity, reserves inbox, then executes", async () => {
  const d = deps();
  const result = await consumeAgentTaskQueueMessage({ message, ...d, now: () => "2026-12-19T12:00:00.000Z" });
  assert.equal(result.acknowledged, true);
  assert.equal(result.executed, true);
  assert.deepEqual(d.calls.map(call => call[0]), ["load", "reserve", "execute", "complete"]);
  assert.equal(d.calls[2][1].taskId, 12);
  assert.equal(d.calls[2][1].agentId, "system_observer");
  assert.ok(d.calls[2][1].signal instanceof AbortSignal);
  assert.equal(d.calls[2][1].signal.aborted, false);
});
test("rejects malformed messages before trusted reads or execution", async () => {
  const d = deps();
  const result = await consumeAgentTaskQueueMessage({ message: { ...message, taskId: 0 }, ...d });
  assert.equal(result.acknowledged, false);
  assert.equal(result.processed, false);
  assert.equal(result.reason, "task_id_invalid");
  assert.equal(d.calls.length, 0);
});
test("rejects messages without a matching trusted D1 dispatch", async () => {
  const d = deps({ loadTrustedDispatch: async () => null });
  const result = await consumeAgentTaskQueueMessage({ message, ...d });
  assert.equal(result.reason, "untrusted_dispatch_reference");
  assert.equal(d.calls.some(call => call[0] === "execute"), false);
});
test("acknowledges already processed inbox events without executing twice", async () => {
  const d = deps({ reserveInbox: async () => ({ reserved: false, processed: true }) });
  const result = await consumeAgentTaskQueueMessage({ message, ...d });
  assert.equal(result.duplicate, true);
  assert.equal(d.calls.some(call => call[0] === "execute"), false);
});
test("leaves a live inbox reservation unacknowledged", async () => {
  const d = deps({ reserveInbox: async () => ({ reserved: false, reason: "inbox_busy" }) });
  const result = await consumeAgentTaskQueueMessage({ message, ...d });
  assert.equal(result.acknowledged, false);
});
test("leaves unknown execution outcomes retryable", async () => {
  const d = deps({ executeTask: async () => { throw new Error("private"); } });
  const result = await consumeAgentTaskQueueMessage({ message, ...d });
  assert.equal(result.reason, "execution_outcome_unknown");
  assert.equal(d.calls.some(call => call[0] === "complete"), false);
});
test("does not consume transient non-terminal task results", async () => {
  const d = deps({ executeTask: async () => ({ executed: false, reason: "task_not_claimable", task: { status: "queued" } }) });
  const result = await consumeAgentTaskQueueMessage({ message, ...d });
  assert.equal(result.acknowledged, false);
  assert.equal(d.calls.some(call => call[0] === "complete"), false);
});
test("does not acknowledge if inbox fencing rejects completion", async () => {
  const d = deps({ completeInbox: async () => false });
  const result = await consumeAgentTaskQueueMessage({ message, ...d });
  assert.equal(result.reason, "inbox_lease_lost");
});
test("rejects transport envelopes that try to add an agent identity", async () => {
  const d = deps();
  const result = await consumeAgentTaskQueueMessage({
    message: { ...message, agentId: "publishing_manager" }, ...d
  });
  assert.equal(result.acknowledged, false);
  assert.equal(result.processed, false);
  assert.equal(result.reason, "envelope_shape_invalid");
  assert.equal(d.calls.length, 0);
});


test("renews the inbox lease while a long-running execution is in flight", async () => {
  const d = deps({
    executeTask: async () => {
      await new Promise(resolve => setTimeout(resolve, 850));
      return { executed: true, task: { status: "completed" } };
    }
  });
  const result = await consumeAgentTaskQueueMessage({
    message, ...d,
    now: () => new Date().toISOString(),
    inboxLeaseMs: 1000,
    inboxHeartbeatIntervalMs: 100
  });
  assert.equal(result.acknowledged, true);
  assert.equal(result.executed, true);
  assert.ok(d.calls.filter(call => call[0] === "renew").length >= 2);
});

test("waits for an in-flight inbox heartbeat before deciding whether completion is safe", async () => {
  for (const renewalResult of [true, false]) {
    let resolveRenewal;
    let renewalStartedResolve;
    let executionReturnedResolve;
    const renewalStarted = new Promise(resolve => { renewalStartedResolve = resolve; });
    const executionReturned = new Promise(resolve => { executionReturnedResolve = resolve; });
    const renewal = new Promise(resolve => { resolveRenewal = resolve; });
    let completed = false;
    const d = deps({
      renewInbox: async () => {
        renewalStartedResolve();
        return renewal;
      },
      executeTask: async () => {
        await new Promise(resolve => setTimeout(resolve, 80));
        executionReturnedResolve();
        return { executed: true, task: { status: "completed" } };
      },
      completeInbox: async () => { completed = true; return true; }
    });
    const consuming = consumeAgentTaskQueueMessage({
      message, ...d, inboxLeaseMs: 1000, inboxHeartbeatIntervalMs: 50
    });

    await renewalStarted;
    await executionReturned;
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(completed, false, "completion must wait for the pending heartbeat");

    resolveRenewal(renewalResult);
    const result = await consuming;
    if (renewalResult) {
      assert.equal(result.acknowledged, true);
      assert.equal(completed, true);
    } else {
      assert.equal(result.acknowledged, false);
      assert.equal(result.reason, "inbox_lease_lost");
      assert.equal(completed, false);
    }
  }
});

test("aborts in-flight execution and refuses inbox completion after lease renewal is lost", async () => {
  let completed = false;
  let observedAbort = false;
  const d = deps({
    renewInbox: async () => false,
    executeTask: async ({ signal }) => {
      await new Promise(resolve => {
        if (signal.aborted) return resolve();
        signal.addEventListener("abort", resolve, { once: true });
      });
      observedAbort = signal.aborted;
      return { executed: true, task: { status: "completed" } };
    },
    completeInbox: async () => { completed = true; return true; }
  });
  const result = await consumeAgentTaskQueueMessage({
    message, ...d, inboxLeaseMs: 1000, inboxHeartbeatIntervalMs: 50
  });
  assert.equal(observedAbort, true);
  assert.equal(result.acknowledged, false);
  assert.equal(result.reason, "inbox_lease_lost");
  assert.equal(completed, false);
});

test("aborts execution and leaves the Queue message retryable when inbox heartbeat renewal throws", async () => {
  let completed = false;
  let observedAbort = false;
  const d = deps({
    renewInbox: async () => { throw new Error("transient inbox renewal failure"); },
    executeTask: async ({ signal }) => {
      await new Promise(resolve => {
        if (signal.aborted) return resolve();
        signal.addEventListener("abort", resolve, { once: true });
      });
      observedAbort = signal.aborted;
      return { executed: true, task: { status: "completed" } };
    },
    completeInbox: async () => { completed = true; return true; }
  });
  const result = await consumeAgentTaskQueueMessage({
    message, ...d, inboxLeaseMs: 1000, inboxHeartbeatIntervalMs: 50
  });
  assert.equal(observedAbort, true);
  assert.equal(result.acknowledged, false);
  assert.equal(result.reason, "inbox_lease_lost");
  assert.equal(completed, false);
});


test("keeps authorization and availability denials retryable while the task remains queued", async () => {
  const nonTerminalReasons = [
    "durable_executor_task_not_allowlisted",
    "durable_executor_handler_unavailable",
    "agent_mismatch",
    "owner_approval_required",
    "unsupported_task_type",
    "agent_unavailable",
    "capability_not_available",
    "tool_not_allowed",
    "permission_not_granted"
  ];

  for (const reason of nonTerminalReasons) {
    const d = deps({
      executeTask: async () => ({
        executed: false,
        reason,
        task: { status: "queued" }
      })
    });
    const result = await consumeAgentTaskQueueMessage({ message, ...d });
    assert.equal(result.acknowledged, false, reason);
    assert.equal(result.processed, false, reason);
    assert.equal(d.calls.some(call => call[0] === "complete"), false, reason);
  }
});

test("acknowledges only when the durable task state is terminal", async () => {
  for (const status of ["completed", "failed"]) {
    const d = deps({
      executeTask: async () => ({
        executed: false,
        reason: "terminal_task_result",
        task: { status }
      })
    });
    const result = await consumeAgentTaskQueueMessage({ message, ...d });
    assert.equal(result.acknowledged, true, status);
    assert.equal(result.processed, true, status);
    assert.equal(d.calls.some(call => call[0] === "complete"), true, status);
  }
});
