import test from "node:test";
import assert from "node:assert/strict";
import { inspectPreviousDuplicateDelivery } from "../scripts/inspect-agent-queue-nonprod-duplicate-delivery.mjs";

const ACCOUNT = "a1e4daaab4f7530b73066d440323d390";
const SOURCE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const DLQ_ID = "abcdef0123456789abcdef0123456789";
const TARGET_RUN_ID = "52557183093";
const EVENT_ID = `evt_vcs_duplicate_${TARGET_RUN_ID}`;
const IDEMPOTENCY_KEY = `vcs-agent-queue-duplicate-delivery:${TARGET_RUN_ID}`;

test("requires a token before making any remote request", async () => {
  let calls = 0;
  await assert.rejects(
    inspectPreviousDuplicateDelivery({ token: "", targetRunId: TARGET_RUN_ID, fetchImpl: async () => { calls += 1; } }),
    /TOKEN is required/
  );
  assert.equal(calls, 0);
});

test("rejects an invalid target run ID before making any remote request", async () => {
  let calls = 0;
  await assert.rejects(
    inspectPreviousDuplicateDelivery({ token: "test-token", targetRunId: "../latest", fetchImpl: async () => { calls += 1; } }),
    /valid numeric GitHub Actions run ID/
  );
  assert.equal(calls, 0);
});

test("inspects only the selected run and both Queue depths using GET and read-only D1 queries", async () => {
  const calls = [];
  let overridesMissingHeartbeat = false;
  const fetchImpl = async (url, options = {}) => {
    const path = new URL(String(url)).pathname;
    calls.push({ path, method: options.method || "GET", body: options.body });
    let result;
    if (path.endsWith("/d1/database/436b1bbd-a360-40f4-9777-eb7c550e0c61/query")) {
      const requestBody = JSON.parse(options.body);
      if (requestBody.sql.startsWith("PRAGMA table_info(agent_task_queue_inbox)")) {
        result = [{ success: true, results: [
          { name: "event_id" }, { name: "task_id" }, { name: "idempotency_key" },
          { name: "state" }, { name: "lease_token" }, { name: "lease_expires_at" },
          { name: "attempt_count" }, { name: "received_at" },
          ...(overridesMissingHeartbeat ? [] : [{ name: "heartbeat_at" }])
        ] }];
      } else if (requestBody.sql.includes("sqlite_schema") && requestBody.sql.includes("'d1_migrations'")) {
        result = [{ success: true, results: [{ name: "d1_migrations" }] }];
      } else if (requestBody.sql.includes("sqlite_schema") && requestBody.sql.includes("'agent_task_effects'")) {
        result = [{ success: true, results: [
          { name: "agent_task_effects" }, { name: "agent_task_effect_events" }
        ] }];
      } else if (requestBody.sql.startsWith("SELECT name FROM d1_migrations")) {
        result = [{ success: true, results: [
          { name: "0000_create_agent_task_legacy_baseline.sql" },
          { name: "0006_durable_agent_task_recovery.sql" },
          { name: "0007_durable_agent_task_queue_inbox.sql" },
          { name: "0008_monotonic_queue_inbox_heartbeats.sql" },
          { name: "0009_durable_agent_task_effect_journal.sql" }
        ] }];
      } else if (requestBody.sql.includes("FROM agent_task_effects WHERE task_id")) {
        assert.deepEqual(requestBody.params, [207]);
        result = [{ success: true, results: [
          { effect_id: 3, operation_key: "observer.snapshot", operation_type: "read_snapshot",
            state: "prepared", provider: null, provider_operation_id: null,
            attempt_generation: 1, last_lease_generation: 1, error_class: null,
            created_at: "2026-12-29T00:00:00.000Z", updated_at: "2026-12-29T00:00:00.000Z", resolved_at: null }
        ] }];
      } else {
        const params = requestBody.params;
        assert.deepEqual(params, [EVENT_ID, EVENT_ID, EVENT_ID, IDEMPOTENCY_KEY]);
        result = [{ success: true, results: [{
        task_id: 207, agent_role: "system_observer", task_type: "agent_registry_snapshot",
        task_status: "queued", attempts: 0, recovery_state: "ready",
        error_message: null,
        event_id: EVENT_ID, event_type: "agent_task_dispatch",
        dedupe_key: IDEMPOTENCY_KEY,
        payload_json: JSON.stringify({ version: 1, taskId: 207, eventId: EVENT_ID }),
        delivery_state: "delivered", outbox_attempt_count: 1,
        inbox_event_id: null, inbox_state: null, outcome: null
      }] }];
      }
    } else if (path.endsWith("/queues")) {
      result = [
        { queue_id: SOURCE_ID, queue_name: "vcs-agent-task-dispatch-nonprod" },
        { queue_id: DLQ_ID, queue_name: "vcs-agent-task-dispatch-nonprod-dlq" }
      ];
    } else if (path.endsWith("/metrics")) {
      result = { backlog_count: path.includes(DLQ_ID) ? 0 : 0 };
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

  const result = await inspectPreviousDuplicateDelivery({
    token: "test-token", targetRunId: TARGET_RUN_ID, fetchImpl
  });
  assert.equal(result.targetRunId, TARGET_RUN_ID);
  assert.equal(result.taskFound, true);
  assert.equal(result.durableState.taskId, 207);
  assert.equal(result.durableState.payload.hasConsumerPayloadIdentity, true);
  assert.equal(result.queueDepth.sourceBacklogCount, 0);
  assert.equal(result.queueDepth.deadLetterBacklogCount, 0);
  assert.equal(result.queueDepth.dlqMetricsAvailable, true);
  assert.equal(result.schemaReadiness.inboxHeartbeatAtColumnPresent, true);
  assert.equal(result.schemaReadiness.ready, true);
  assert.equal(result.schemaReadiness.migrationLedgerPresent, true);
  assert.equal(result.schemaReadiness.requiredMigrationRecorded, true);
  assert.equal(result.schemaReadiness.effectJournalMigrationRecorded, true);
  assert.equal(result.schemaReadiness.effectJournalTablesPresent, true);
  assert.equal(result.durableState.effectJournal.length, 1);
  assert.equal(result.durableState.effectJournal[0].state, "prepared");
  assert.deepEqual(result.schemaReadiness.appliedMigrations, [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0007_durable_agent_task_queue_inbox.sql",
    "0008_monotonic_queue_inbox_heartbeats.sql",
    "0009_durable_agent_task_effect_journal.sql"
  ]);
  assert.equal(result.safety.readOnly, true);
  assert.equal(calls.length, 12);
  for (const call of calls) {
    if (call.path.includes("/queues/")) assert.equal(call.method, "GET");
    if (call.path.endsWith("/query")) {
      assert.equal(call.method, "POST");
      const sql = JSON.parse(call.body).sql;
      assert.match(sql, sql.startsWith("PRAGMA") ? /^PRAGMA/i : /^\s*SELECT/i);
    } else if (call.path.includes("/d1/database/")) {
      assert.equal(call.method, "GET");
    }
  }
  assert.equal(calls.some(call => call.path.endsWith("/messages")), false);

  overridesMissingHeartbeat = true;
  const missing = await inspectPreviousDuplicateDelivery({
    token: "test-token", targetRunId: TARGET_RUN_ID, fetchImpl
  });
  assert.equal(missing.schemaReadiness.inboxHeartbeatAtColumnPresent, false);
  assert.equal(missing.schemaReadiness.ready, false);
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
    inspectPreviousDuplicateDelivery({ token: "test-token", targetRunId: TARGET_RUN_ID, fetchImpl }),
    /DLQ must resolve exactly once/
  );
});
