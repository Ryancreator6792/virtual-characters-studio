import test from "node:test";
import assert from "node:assert/strict";
import { inspectPreviousDuplicateDelivery } from "../scripts/inspect-agent-queue-nonprod-duplicate-delivery.mjs";

const ACCOUNT = "a1e4daaab4f7530b73066d440323d390";
const SOURCE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const DLQ_ID = "abcdef0123456789abcdef0123456789";

test("requires a token before making any remote request", async () => {
  let calls = 0;
  await assert.rejects(
    inspectPreviousDuplicateDelivery({ token: "", fetchImpl: async () => { calls += 1; } }),
    /TOKEN is required/
  );
  assert.equal(calls, 0);
});

test("inspects the fixed task and both Queue depths using GET and SELECT only", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const path = new URL(String(url)).pathname;
    calls.push({ path, method: options.method || "GET", body: options.body });
    let result;
    if (path.endsWith("/d1/database/436b1bbd-a360-40f4-9777-eb7c550e0c61/query")) {
      result = [{ success: true, results: [{
        task_id: 107, agent_role: "system_observer", task_type: "agent_registry_snapshot",
        task_status: "queued", attempts: 0, recovery_state: "ready",
        event_id: "evt_vcs_duplicate_52534446592", event_type: "agent_task_dispatch",
        dedupe_key: "vcs-agent-queue-duplicate-delivery:52534446592",
        payload_json: JSON.stringify({ version: 1 }), delivery_state: "delivered",
        outbox_attempt_count: 1, inbox_event_id: null, inbox_state: null, outcome: null
      }] }];
    } else if (path.endsWith("/queues")) {
      result = [
        { queue_id: SOURCE_ID, queue_name: "vcs-agent-task-dispatch-nonprod" },
        { queue_id: DLQ_ID, queue_name: "vcs-agent-task-dispatch-nonprod-dlq" }
      ];
    } else if (path.endsWith("/metrics")) {
      result = { backlog_count: path.includes(DLQ_ID) ? 2 : 0 };
    } else if (path.endsWith("/d1/database/436b1bbd-a360-40f4-9777-eb7c550e0c61")) {
      result = { name: "vcs-agent-queue-nonprod", uuid: "436b1bbd-a360-40f4-9777-eb7c550e0c61" };
    } else if (path.endsWith("/queues/" + SOURCE_ID)) {
      result = { queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: SOURCE_ID };
    } else if (path.endsWith("/queues/" + DLQ_ID)) {
      result = { queue_name: "vcs-agent-task-dispatch-nonprod-dlq", queue_id: DLQ_ID };
    } else {
      throw new Error("Unexpected endpoint: " + path);
    }
    return { ok: true, status: 200, json: async () => ({ success: true, result }) };
  };

  const result = await inspectPreviousDuplicateDelivery({ token: "test-token", fetchImpl });
  assert.equal(result.taskFound, true);
  assert.equal(result.durableState.taskId, 107);
  assert.equal(result.durableState.payload.hasConsumerPayloadIdentity, false);
  assert.equal(result.queueDepth.sourceBacklogCount, 0);
  assert.equal(result.queueDepth.deadLetterBacklogCount, 2);
  assert.equal(result.queueDepth.dlqMetricsAvailable, true);
  assert.equal(result.safety.readOnly, true);
  assert.equal(calls.length, 7);
  for (const call of calls) {
    if (call.path.includes("/queues/")) assert.equal(call.method, "GET");
    if (call.path.endsWith("/query")) {
      assert.equal(call.method, "POST");
      assert.match(JSON.parse(call.body).sql, /^\\s*SELECT/i);
    } else if (call.path.includes("/d1/database/")) {
      assert.equal(call.method, "GET");
    }
  }
  assert.equal(calls.some(call => call.path.endsWith("/messages")), false);
});

test("fails closed when the Nonprod DLQ cannot be resolved uniquely", async () => {
  const fetchImpl = async url => {
    const path = new URL(String(url)).pathname;
    let result;
    if (path.endsWith("/query")) {
      result = [{ success: true, results: [] }];
    } else if (path.endsWith("/queues")) {
      result = [{ queue_id: SOURCE_ID, queue_name: "vcs-agent-task-dispatch-nonprod" }];
    } else if (path.endsWith("/d1/database/436b1bbd-a360-40f4-9777-eb7c550e0c61")) {
      result = { name: "vcs-agent-queue-nonprod", uuid: "436b1bbd-a360-40f4-9777-eb7c550e0c61" };
    } else if (path.endsWith("/queues/" + SOURCE_ID)) {
      result = { queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: SOURCE_ID };
    } else if (path.endsWith("/metrics")) {
      result = { backlog_count: 0 };
    } else {
      throw new Error("Unexpected endpoint: " + path);
    }
    return { ok: true, status: 200, json: async () => ({ success: true, result }) };
  };
  await assert.rejects(
    inspectPreviousDuplicateDelivery({ token: "test-token", fetchImpl }),
    /DLQ must resolve exactly once/
  );
});
