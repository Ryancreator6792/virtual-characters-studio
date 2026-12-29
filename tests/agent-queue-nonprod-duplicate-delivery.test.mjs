import test from "node:test";
import assert from "node:assert/strict";
import { runNonprodDuplicateQueueDelivery } from "../scripts/run-agent-queue-nonprod-duplicate-delivery.mjs";
import { validateAgentTaskDispatchEnvelope } from "../src/agents/agent-task-queue-message-contract.js";

const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
const QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const CONFIRMATION = "RUN_TWO_IDENTICAL_NONPROD_QUEUE_DELIVERIES";
const RUN_ID = "50599900002";
const NOW = "2026-12-21T10:00:00.000Z";

function response(result, status = 200) {
  return { ok: status >= 200 && status < 300, status, async json() { return { success: true, errors: [], result }; } };
}
function d1(results, changes = 0) {
  return response([{ success: true, results, meta: { changes, last_row_id: 601 } }]);
}
function createHarness(overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method, body });
    if (url.endsWith(`/accounts/${ACCOUNT_ID}`) && method === "GET") return response({ id: ACCOUNT_ID });
    if (url.endsWith(`/d1/database/${DATABASE_ID}`) && method === "GET") return response({ name: "vcs-agent-queue-nonprod", uuid: DATABASE_ID });
    if (url.endsWith(`/queues/${QUEUE_ID}`) && method === "GET") return response({ queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: QUEUE_ID });
    if (url.endsWith(`/queues/${QUEUE_ID}/consumers`) && method === "GET") {
      if (overrides.noConsumer) return response([]);
      const field = overrides.consumerField || "script";
      return response([{ type: "worker", [field]: "vcs-agent-queue-consumer-nonprod" }]);
    }
    if (url.endsWith(`/queues/${QUEUE_ID}/metrics`) && method === "GET") return response({ backlog_count: overrides.backlog ?? 0 });
    if (url.endsWith(`/d1/database/${DATABASE_ID}/query`) && method === "POST") {
      if (Array.isArray(body.batch)) return response((overrides.batchChanges || [1,1,1]).map(changes => ({ success: true, results: [], meta: { changes } })));
      const sql = body.sql || "";
      if (sql.includes("FROM d1_migrations")) return d1(overrides.missingEffectJournalLedger ? [] : [{ name: "0009_durable_agent_task_effect_journal.sql" }]);
      if (sql.includes("idx_agent_task_effects_task_state")) return d1(overrides.missingEffectJournal ? [] : ["agent_task_effects","agent_task_effect_events","idx_agent_task_effects_task_state","idx_agent_task_effect_events_task_created","agent_task_effects_identity_immutable","agent_task_effects_valid_transition","agent_task_effects_append_insert_event","agent_task_effects_append_transition_event","agent_task_effect_events_block_update","agent_task_effect_events_block_delete"].map(name => ({ name })));
      if (sql.includes("sqlite_schema") && sql.includes("type = 'table'")) return d1(["agent_task_events","agent_task_outbox","agent_task_queue_inbox","agent_tasks"].map(name => ({ name })));
      if (sql.includes("PRAGMA table_info(agent_task_queue_inbox)")) {
        const inboxColumns = ["event_id","task_id","idempotency_key","state","lease_token","lease_expires_at","attempt_count","received_at"];
        if (!overrides.missingInboxHeartbeat) inboxColumns.push("heartbeat_at");
        return d1(inboxColumns.map(name => ({ name })));
      }
      if (sql.includes("PRAGMA table_info(agent_tasks)")) return d1(["agent_role","task_type","input_data","status","attempts","idempotency_scope","idempotency_key","request_fingerprint","recovery_state"].map(name => ({ name })));
      if (sql.includes("PRAGMA index_list(agent_tasks)")) return d1([{ name: "idx_agent_tasks_idempotency_scope_key", unique: 1 }]);
      if (sql.includes("PRAGMA index_list(agent_task_outbox)")) return d1([{ name: "outbox_unique", unique: 1 }]);
      if (sql.includes("PRAGMA index_list(agent_task_queue_inbox)")) return d1([{ name: "inbox_unique", unique: 1 }]);
      if (sql.includes("WHERE id IN (101, 102, 103, 104)")) return d1([
        { id:101,status:"queued" },{ id:102,status:"processing" },{ id:103,status:"completed" },{ id:104,status:"failed" }
      ]);
      if (sql.includes("INNER JOIN agent_task_outbox")) return d1([{
        id: 601, agent_role: "system_observer", task_type: "agent_registry_snapshot",
        status: "queued", recovery_state: "ready", event_id: `evt_vcs_duplicate_${RUN_ID}`,
        dedupe_key: `vcs-agent-queue-duplicate-delivery:${RUN_ID}`, event_type: "agent_task_dispatch",
        payload_json: JSON.stringify(overrides.invalidPayload
          ? { version: 1 }
          : { version: 1, taskId: 601, eventId: `evt_vcs_duplicate_${RUN_ID}` }),
        delivery_state: "pending", attempt_count: 0
      }]);
      if (sql.includes("SET delivery_state = 'delivering'")) return d1([], 1);
      if (sql.includes("SET delivery_state = 'delivered'")) return d1([], 1);
      if (sql.includes("SELECT t.id, t.status, t.attempts")) {
        return d1([{
          id:601,status:overrides.taskStatus || "completed",attempts:overrides.attempts ?? 1,
          task_count:1,event_count:1,outbox_count:1,inbox_count:1,
          inbox_state:"processed",outcome:"executed",delivery_state:"delivered"
        }]);
      }
      throw new Error("Unexpected D1 query: " + sql);
    }
    if (url.endsWith(`/queues/${QUEUE_ID}/messages`) && method === "POST") {
      const publishNumber = calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`) && call.method === "POST").length;
      if (overrides.publishErrorAt === publishNumber) throw new Error("simulated ambiguous publish");
      return response({ message_id: `msg-${publishNumber}` });
    }
    throw new Error("Unexpected Cloudflare request: " + method + " " + url);
  };
  return { calls, fetchImpl };
}
const input = {
  token:"test-token", confirmation:CONFIRMATION, runId:RUN_ID,
  clock:() => NOW, randomBytesImpl:size => Buffer.alloc(size, 9), sleepImpl:async () => {}
};

test("publishes the same immutable envelope exactly twice and verifies one execution", async () => {
  const h = createHarness();
  const result = await runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl });
  const publishes = h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`) && call.method === "POST");
  assert.equal(publishes.length, 2);
  assert.deepEqual(publishes[0].body, publishes[1].body);
  const contract = validateAgentTaskDispatchEnvelope(publishes[0].body.body);
  assert.equal(contract.valid, true);
  assert.deepEqual(contract.message.payload, {
    version: 1, taskId: 601, eventId: `evt_vcs_duplicate_${RUN_ID}`
  });
  assert.equal(result.messageCount, 2);
  assert.equal(result.status, "duplicate_delivery_deduplicated_single_execution");
  assert.equal(result.verification.taskAttempts, 1);
  assert.equal(result.verification.inboxCount, 1);
  assert.deepEqual(result.publishResponses.map(item => item.publishNumber), [1,2]);
});

test("refuses to publish an outbox payload that violates the production consumer contract", async () => {
  const h = createHarness({ invalidPayload: true });
  await assert.rejects(
    runNonprodDuplicateQueueDelivery({ ...input, fetchImpl: h.fetchImpl }),
    /persisted task\/outbox record differs from the fixed duplicate-delivery contract/
  );
  assert.equal(h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 0);
});

test("aborts before any D1 writes or Queue publishes when the inbox heartbeat migration is missing", async () => {
  const h = createHarness({ missingInboxHeartbeat:true });
  await assert.rejects(
    runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }),
    /heartbeat_at column is missing; apply migration 0008/
  );
  assert.equal(h.calls.some(call => call.body?.batch), false);
  assert.equal(h.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});


test("aborts before any D1 writes or Queue publishes when the durable effect journal migration is missing", async () => {
  const h = createHarness({ missingEffectJournal:true });
  await assert.rejects(
    runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }),
    /durable effect journal schema is incomplete; apply migration 0009/
  );
  assert.equal(h.calls.some(call => call.body?.batch), false);
  assert.equal(h.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});

test("aborts before any D1 writes or Queue publishes when migration 0009 is absent from the ledger", async () => {
  const h = createHarness({ missingEffectJournalLedger:true });
  await assert.rejects(
    runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }),
    /migration 0009 is not recorded in the D1 migration ledger/
  );
  assert.equal(h.calls.some(call => call.body?.batch), false);
  assert.equal(h.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});

test("rejects missing confirmation before remote access", async () => {
  let calls = 0;
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, confirmation:"no", fetchImpl:async()=>{calls++;} }), /confirmation is missing or invalid/);
  assert.equal(calls, 0);
});

test("rejects missing token before remote access", async () => {
  let calls = 0;
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, token:"", fetchImpl:async()=>{calls++;} }), /TOKEN is required/);
  assert.equal(calls, 0);
});

test("aborts before D1 writes if the consumer is not attached", async () => {
  const h = createHarness({ noConsumer:true });
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }), /consumer Worker is not attached/);
  assert.equal(h.calls.some(call => call.body?.batch), false);
  assert.equal(h.calls.some(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)), false);
});

test("aborts before writes when Queue backlog is non-zero", async () => {
  const h = createHarness({ backlog:1 });
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }), /backlog is non-zero/);
  assert.equal(h.calls.some(call => call.body?.batch), false);
});

test("does not publish if this run ID already has a task record", async () => {
  const h = createHarness({ batchChanges:[0,1,1] });
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }), /already owns a task/);
  assert.equal(h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 0);
});

test("does not retry an ambiguous first publish or send a second message", async () => {
  const h = createHarness({ publishErrorAt:1 });
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }), /simulated ambiguous publish/);
  assert.equal(h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 1);
});

test("does not send a third message after the two required publishes", async () => {
  const h = createHarness();
  await runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl });
  assert.equal(h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 2);
});

test("fails closed if the task executed more than once", async () => {
  const h = createHarness({ attempts:2 });
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, fetchImpl:h.fetchImpl }), /Duplicate execution/);
  assert.equal(h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 2);
});

test("does not retry if outbox acknowledgement is lost after both publishes", async () => {
  const h = createHarness();
  const original = h.fetchImpl;
  const fetchImpl = async (url, options={}) => {
    if (url.endsWith(`/d1/database/${DATABASE_ID}/query`) && options.method === "POST") {
      const body = JSON.parse(options.body || "{}");
      if (body.sql?.includes("SET delivery_state = 'delivered'")) return d1([],0);
    }
    return original(url, options);
  };
  await assert.rejects(runNonprodDuplicateQueueDelivery({ ...input, fetchImpl }), /outbox acknowledgement was lost/);
  assert.equal(h.calls.filter(call => call.url.endsWith(`/queues/${QUEUE_ID}/messages`)).length, 2);
});
