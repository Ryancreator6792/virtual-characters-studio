import test from "node:test";
import assert from "node:assert/strict";
import { runNonprodAgentQueueOneShot } from "../scripts/run-agent-queue-nonprod-one-shot.mjs";

const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
const QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const CONFIRMATION = "RUN_ONE_NONPROD_QUEUE_SMOKE_TEST";
const RUN_ID = "50599900001";
const NOW = "2026-12-20T10:00:00.000Z";

function apiResponse(result, { status = 200, success = true } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return { success, errors: [], result }; }
  };
}

function d1Response(results, changes = 0) {
  return apiResponse([{
    success: true,
    results,
    meta: { changes, last_row_id: 501 }
  }]);
}

function createHarness(overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method, body });

    if (url.endsWith(`/d1/database/${DATABASE_ID}`) && method === "GET") {
      return apiResponse({ name: "vcs-agent-queue-nonprod", uuid: DATABASE_ID });
    }
    if (url.endsWith(`/queues/${QUEUE_ID}`) && method === "GET") {
      return apiResponse({ queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: QUEUE_ID });
    }
    if (url.endsWith(`/queues/${QUEUE_ID}/consumers`) && method === "GET") {
      const field = overrides.consumerField ?? "script";
      return apiResponse([{ type: "worker", [field]: "vcs-agent-queue-consumer-nonprod" }]);
    }
    if (url.endsWith(`/queues/${QUEUE_ID}/metrics`) && method === "GET") {
      return apiResponse({ backlog_count: overrides.backlogCount ?? 0, backlog_bytes: 0, oldest_message_timestamp_ms: 0 });
    }
    if (url.endsWith(`/d1/database/${DATABASE_ID}/query`) && method === "POST") {
      if (Array.isArray(body?.batch)) {
        const changes = overrides.batchChanges ?? [1, 1, 1];
        return apiResponse(changes.map(value => ({
          success: true, results: [], meta: { changes: value }
        })));
      }
      const sql = body.sql || "";
      if (sql.includes("sqlite_schema")) {
        return d1Response([
          { name: "agent_task_events" },
          { name: "agent_task_outbox" },
          { name: "agent_task_queue_inbox" },
          { name: "agent_tasks" }
        ]);
      }
      if (sql.includes("PRAGMA table_info")) {
        return d1Response([
          "agent_role", "task_type", "input_data", "status",
          "idempotency_scope", "idempotency_key", "request_fingerprint", "recovery_state"
        ].map(name => ({ name })));
      }
      if (sql.includes("PRAGMA index_list(agent_tasks)")) {
        return d1Response([{ name: "idx_agent_tasks_idempotency_scope_key", unique: 1 }]);
      }
      if (sql.includes("PRAGMA index_list(agent_task_outbox)")) {
        return d1Response([{ name: "sqlite_autoindex_agent_task_outbox_1", unique: 1 }]);
      }
      if (sql.includes("PRAGMA index_list(agent_task_queue_inbox)")) {
        return d1Response([{ name: "sqlite_autoindex_agent_task_queue_inbox_1", unique: 1 }]);
      }
      if (sql.includes("WHERE id IN (101, 102, 103, 104)")) {
        return d1Response([
          { id: 101, status: "queued" },
          { id: 102, status: "processing" },
          { id: 103, status: "completed" },
          { id: 104, status: "failed" }
        ]);
      }
      if (sql.includes("agent_task_queue_inbox i")) {
        return d1Response([{
          status: "completed",
          inbox_state: "processed",
          outcome: "executed",
          delivery_state: "delivered"
        }]);
      }
      if (sql.includes("INNER JOIN agent_task_outbox")) {
        return d1Response([{
          id: 501,
          agent_role: "system_observer",
          task_type: "agent_registry_snapshot",
          status: "queued",
          recovery_state: "ready",
          event_id: `evt_vcs_oneshot_${RUN_ID}`,
          dedupe_key: `vcs-agent-queue-one-shot:${RUN_ID}`,
          event_type: "agent_task_dispatch",
          payload_json: '{"version":1}',
          delivery_state: "pending",
          attempt_count: 0
        }]);
      }
      if (sql.includes("SET delivery_state = 'delivering'")) {
        return d1Response([], overrides.claimChanges ?? 1);
      }
      if (sql.includes("SET delivery_state = 'delivered'")) {
        return d1Response([], overrides.ackChanges ?? 1);
      }
      throw new Error("Unexpected D1 query in test: " + sql);
    }
    if (url.endsWith(`/queues/${QUEUE_ID}/messages`) && method === "POST") {
      if (overrides.publishError) throw new Error("simulated transport outcome unknown");
      return apiResponse({ metadata: { metrics: { backlog_count: 1 } } });
    }
    throw new Error("Unexpected Cloudflare request: " + method + " " + url);
  };
  return { calls, fetchImpl };
}

const baseInput = {
  token: "nonprod-test-token",
  confirmation: CONFIRMATION,
  runId: RUN_ID,
  fetchImpl: undefined,
  clock: () => NOW,
  randomBytesImpl: size => Buffer.alloc(size, 7),
  sleepImpl: async () => {}
};

test("publishes exactly one fixed allowlisted observer message and acknowledges the outbox", async () => {
  const harness = createHarness();
  const result = await runNonprodAgentQueueOneShot({
    ...baseInput,
    fetchImpl: harness.fetchImpl
  });

  const publishCalls = harness.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`) && call.method === "POST");
  assert.equal(publishCalls.length, 1);
  assert.deepEqual(publishCalls[0].body, {
    body: {
      eventId: `evt_vcs_oneshot_${RUN_ID}`,
      taskId: 501,
      idempotencyKey: `vcs-agent-queue-one-shot:${RUN_ID}`,
      eventType: "agent_task_dispatch",
      payloadJson: '{"version":1}'
    },
    content_type: "json"
  });
  assert.equal(result.messageCount, 1);
  assert.equal(result.status, "published_acknowledged_and_consumer_completed");
  assert.equal(result.taskId, 501);
  assert.equal(harness.calls.some(call => call.url.includes("workers/scripts") || call.method === "DELETE"), false);
});

test("rejects missing confirmation before making any remote request", async () => {
  let calls = 0;
  await assert.rejects(
    runNonprodAgentQueueOneShot({
      ...baseInput,
      confirmation: "yes",
      fetchImpl: async () => { calls += 1; }
    }),
    /confirmation is missing or invalid/
  );
  assert.equal(calls, 0);
});

test("rejects a missing credential before making any remote request", async () => {
  let calls = 0;
  await assert.rejects(
    runNonprodAgentQueueOneShot({
      ...baseInput,
      token: "",
      fetchImpl: async () => { calls += 1; }
    }),
    /TOKEN is required/
  );
  assert.equal(calls, 0);
});

test("stops before D1 access when the fixed D1 identity does not match", async () => {
  const harness = createHarness();
  const original = harness.fetchImpl;
  const fetchImpl = async (url, options) => {
    if (url.endsWith(`/d1/database/${DATABASE_ID}`)) {
      return apiResponse({ name: "virtual-characters-db", uuid: DATABASE_ID });
    }
    return original(url, options);
  };
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl }),
    /D1 identity does not match/
  );
  assert.equal(harness.calls.some(call => call.url.includes("/d1/database/") && call.url.endsWith("/query")), false);
});


test("accepts the Cloudflare consumer inventory script field", async () => {
  const harness = createHarness({ consumerField: "script" });
  const result = await runNonprodAgentQueueOneShot({
    ...baseInput,
    fetchImpl: harness.fetchImpl
  });
  assert.equal(result.status, "published_acknowledged_and_consumer_completed");
});

test("retains compatibility with the script_name consumer inventory field", async () => {
  const harness = createHarness({ consumerField: "script_name" });
  const result = await runNonprodAgentQueueOneShot({
    ...baseInput,
    fetchImpl: harness.fetchImpl
  });
  assert.equal(result.status, "published_acknowledged_and_consumer_completed");
});

test("rejects conflicting consumer script identifiers", async () => {
  const harness = createHarness();
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith(`/queues/${QUEUE_ID}/consumers`)) {
      return apiResponse([{
        type: "worker",
        script: "unexpected-worker",
        script_name: "vcs-agent-queue-consumer-nonprod"
      }]);
    }
    return harness.fetchImpl(url, options);
  };
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl }),
    /consumer Worker is not attached/
  );
  assert.equal(harness.calls.some(call => call.body?.batch), false);
  assert.equal(harness.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});

test("stops before D1 writes when the fixed consumer is not attached", async () => {
  const harness = createHarness();
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith(`/queues/${QUEUE_ID}/consumers`)) return apiResponse([]);
    return harness.fetchImpl(url, options);
  };
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl }),
    /consumer Worker is not attached/
  );
  assert.equal(harness.calls.some(call => call.body?.batch), false);
  assert.equal(harness.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});

test("refuses to publish when this run ID already owns a task or partial task record", async () => {
  const harness = createHarness({ batchChanges: [0, 1, 1] });
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl: harness.fetchImpl }),
    /already created or partially created/
  );
  assert.equal(harness.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});

test("does not retry or resend after an ambiguous Queue publish outcome", async () => {
  const harness = createHarness({ publishError: true });
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl: harness.fetchImpl }),
    /simulated transport outcome unknown/
  );
  assert.equal(harness.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 1);
  assert.equal(harness.calls.some(call => call.body?.batch), true);
});

test("reports published-but-ack-lost and never resends the message", async () => {
  const harness = createHarness({ ackChanges: 0 });
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl: harness.fetchImpl }),
    /publish succeeded but the outbox acknowledgement was lost/
  );
  assert.equal(harness.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 1);
});

test("stops before D1 writes when the Queue backlog is non-zero", async () => {
  const harness = createHarness({ backlogCount: 2 });
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl: harness.fetchImpl }),
    /Queue backlog is non-zero or unavailable/
  );
  assert.equal(harness.calls.some(call => call.body?.batch), false);
  assert.equal(harness.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`) && call.method === "POST"), false);
});

test("does not publish when the outbox lease cannot be acquired", async () => {
  const harness = createHarness({ claimChanges: 0 });
  await assert.rejects(
    runNonprodAgentQueueOneShot({ ...baseInput, fetchImpl: harness.fetchImpl }),
    /outbox row could not be exclusively claimed/
  );
  assert.equal(harness.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`) && call.method === "POST").length, 0);
});
