import test from "node:test";
import assert from "node:assert/strict";
import { inspectPreviousDuplicateDelivery } from "../scripts/inspect-agent-queue-nonprod-duplicate-delivery.mjs";

test("requires a token before making any remote request", async () => {
  let calls = 0;
  await assert.rejects(
    inspectPreviousDuplicateDelivery({ token: "", fetchImpl: async () => { calls += 1; } }),
    /TOKEN is required/
  );
  assert.equal(calls, 0);
});

test("inspects the fixed prior identity using GET and SELECT only", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET", body: options.body });
    const isD1 = String(url).includes("/d1/database/");
    const isQueue = String(url).includes("/queues/");
    const result = String(url).includes("/query")
      ? [{ success: true, results: [{
          task_id: 777, agent_role: "system_observer", task_type: "agent_registry_snapshot",
          task_status: "queued", attempts: 0, recovery_state: "ready",
          event_id: "evt_vcs_duplicate_52534446592", event_type: "agent_task_dispatch",
          dedupe_key: "vcs-agent-queue-duplicate-delivery:52534446592",
          payload_json: JSON.stringify({ version: 1 }), delivery_state: "delivered",
          outbox_attempt_count: 1, inbox_event_id: null, inbox_state: null, outcome: null
        }] }]
      : String(url).endsWith("/metrics") ? { backlog_count: 0 }
        : isD1 ? { name: "vcs-agent-queue-nonprod", uuid: "436b1bbd-a360-40f4-9777-eb7c550e0c61" }
        : { queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: "3cf20668c6ad4f439e8e245fc44b9d4e" };
    const payload = { success: true, result };
    if (String(url).includes("/query")) {
      return { ok: true, status: 200, json: async () => ({ success: true, result }) };
    }
    return { ok: true, status: 200, json: async () => payload };
  };

  const result = await inspectPreviousDuplicateDelivery({ token: "test-token", fetchImpl });
  assert.equal(result.taskFound, true);
  assert.equal(result.durableState.payload.hasConsumerEnvelope, false);
  assert.equal(result.safety.readOnly, true);
  assert.equal(calls.length, 4);
  for (const call of calls) {
    if (call.url.includes("/queues/")) assert.equal(call.method, "GET");
    if (call.url.includes("/d1/database/") && call.url.includes("/query")) {
      assert.equal(call.method, "POST");
      assert.match(JSON.parse(call.body).sql, /^\s*SELECT/i);
    } else if (call.url.includes("/d1/database/")) {
      assert.equal(call.method, "GET");
    }
  }
  assert.equal(calls.some(call => call.url.endsWith("/messages")), false);
});
