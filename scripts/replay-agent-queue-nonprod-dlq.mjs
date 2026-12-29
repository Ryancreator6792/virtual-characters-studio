import assert from "node:assert/strict";

const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_NAME = "vcs-agent-queue-nonprod";
const DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
const SOURCE_QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const SOURCE_QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const DLQ_NAME = "vcs-agent-task-dispatch-nonprod-dlq";
const CONSUMER_WORKER = "vcs-agent-queue-consumer-nonprod";
const TARGET_RUN_ID = "52557183093";
const TASK_ID = 108;
const EVENT_ID = `evt_vcs_duplicate_${TARGET_RUN_ID}`;
const IDEMPOTENCY_KEY = `vcs-agent-queue-duplicate-delivery:${TARGET_RUN_ID}`;
const EVENT_TYPE = "agent_task_dispatch";
const CONFIRMATION = "REPLAY_TWO_PRESERVED_NONPROD_DLQ_MESSAGES";
const API_BASE = "https://api.cloudflare.com/client/v4";
const REQUEST_TIMEOUT_MS = 20000;

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}
function safeError(payload) {
  return Array.isArray(payload?.errors)
    ? payload.errors.map(item => item?.message || item?.code || "Cloudflare API error").join("; ")
    : "Unknown Cloudflare API error";
}
async function cloudflareRequest(fetchImpl, token, path, { method = "GET", body } = {}) {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error(`Cloudflare returned a non-JSON response (HTTP ${response.status}).`); }
  ensure(response.ok && payload?.success === true,
    `Cloudflare API request failed (HTTP ${response.status}): ${safeError(payload)}`);
  return payload.result;
}
async function queryD1(fetchImpl, token, sql, params = []) {
  const result = await cloudflareRequest(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    { method: "POST", body: { sql, params } });
  ensure(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
    "D1 query response was incomplete.");
  return result[0];
}
export function decodeQueueMessageBody(body) {
  if (body && typeof body === "object" && !Array.isArray(body)) return body;
  ensure(typeof body === "string" && body.length > 0, "DLQ message body is missing.");
  try {
    const parsed = JSON.parse(body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {}
  try {
    const decoded = Buffer.from(body, "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {}
  throw new Error("DLQ message body is not a valid JSON envelope.");
}
export function validatePreservedDlqMessages(messages) {
  ensure(Array.isArray(messages) && messages.length === 2,
    "Expected exactly two preserved DLQ messages; refusing replay.");
  const ids = messages.map(message => message?.id);
  ensure(ids.every(id => typeof id === "string" && id.length > 0) && new Set(ids).size === 2,
    "DLQ message identities are missing or duplicated.");
  const envelopes = messages.map(message => decodeQueueMessageBody(message.body));
  const expectedKeys = ["eventId", "eventType", "idempotencyKey", "payloadJson", "taskId"];
  for (const envelope of envelopes) {
    ensure(JSON.stringify(Object.keys(envelope).sort()) === JSON.stringify(expectedKeys),
      "DLQ envelope shape differs from the approved dispatch contract.");
    ensure(envelope.eventId === EVENT_ID && envelope.taskId === TASK_ID &&
      envelope.idempotencyKey === IDEMPOTENCY_KEY && envelope.eventType === EVENT_TYPE,
      "DLQ message identity does not match the fixed target task.");
    ensure(typeof envelope.payloadJson === "string", "DLQ payloadJson is missing.");
    const payload = JSON.parse(envelope.payloadJson);
    ensure(JSON.stringify(Object.keys(payload).sort()) === JSON.stringify(["eventId", "taskId", "version"]) &&
      payload.version === 1 && payload.taskId === TASK_ID && payload.eventId === EVENT_ID,
      "DLQ payload identity is invalid.");
  }
  ensure(envelopes[0].eventId === envelopes[1].eventId &&
    envelopes[0].taskId === envelopes[1].taskId &&
    envelopes[0].idempotencyKey === envelopes[1].idempotencyKey &&
    envelopes[0].eventType === envelopes[1].eventType &&
    envelopes[0].payloadJson === envelopes[1].payloadJson,
  "The two preserved DLQ messages are not identical JSON envelopes.");
  return envelopes[0];
}
function auditEventId(kind) {
  ensure(["started", "published_1", "published_2", "completed"].includes(kind),
    "Unsupported replay audit event.");
  return `evt_vcs_dlq_replay_${kind}_${TARGET_RUN_ID}`;
}
async function recordAuditEvent(fetchImpl, token, kind, details, now) {
  const result = await queryD1(fetchImpl, token, `
    INSERT INTO agent_task_events
      (event_id, task_id, event_type, correlation_id, details_json, created_at)
    SELECT ?, t.id, ?, ?, ?, ?
    FROM agent_tasks t
    WHERE t.id = ? AND t.idempotency_scope = 'nonprod-duplicate-delivery-smoke-v1'
      AND t.idempotency_key = ?
      AND EXISTS (
        SELECT 1 FROM agent_task_outbox o
        WHERE o.event_id = ? AND o.task_id = t.id AND o.dedupe_key = ?
          AND o.delivery_state = 'delivered'
      )
      AND NOT EXISTS (SELECT 1 FROM agent_task_events e WHERE e.event_id = ?)
  `, [
    auditEventId(kind), `queue_dlq_replay_${kind}`, EVENT_ID,
    JSON.stringify(details), now, TASK_ID, IDEMPOTENCY_KEY,
    EVENT_ID, IDEMPOTENCY_KEY, auditEventId(kind)
  ]);
  ensure(Number(result?.meta?.changes ?? 0) === 1,
    `Replay audit fence ${kind} already exists or its task/outbox identity changed; refusing to continue.`);
}
async function readTaskState(fetchImpl, token) {
  const result = await queryD1(fetchImpl, token, `
    SELECT t.id, t.agent_role, t.task_type, t.status, t.attempts, t.recovery_state,
      e.event_id, e.event_type, o.dedupe_key, o.payload_json, o.delivery_state,
      o.attempt_count AS outbox_attempt_count,
      i.event_id AS inbox_event_id, i.state AS inbox_state, i.outcome,
      (SELECT COUNT(*) FROM agent_task_queue_inbox x
        WHERE x.task_id = t.id AND x.event_id = ?) AS inbox_count
    FROM agent_tasks t
    LEFT JOIN agent_task_events e ON e.task_id = t.id AND e.event_id = ?
    LEFT JOIN agent_task_outbox o ON o.task_id = t.id AND o.event_id = ?
    LEFT JOIN agent_task_queue_inbox i ON i.task_id = t.id AND i.event_id = ?
    WHERE t.id = ? AND t.idempotency_scope = 'nonprod-duplicate-delivery-smoke-v1'
      AND t.idempotency_key = ? LIMIT 2
  `, [EVENT_ID, EVENT_ID, EVENT_ID, EVENT_ID, TASK_ID, IDEMPOTENCY_KEY]);
  ensure(Array.isArray(result.results) && result.results.length === 1,
    "The fixed Nonprod task identity is missing or ambiguous.");
  return result.results[0];
}
async function verifyPreflight(fetchImpl, token) {
  const [database, queues, sourceQueue, sourceMetrics, consumers, schema, migrations, state] =
    await Promise.all([
      cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}`),
      cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues?page=1&per_page=100`),
      cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${SOURCE_QUEUE_ID}`),
      cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${SOURCE_QUEUE_ID}/metrics`),
      cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${SOURCE_QUEUE_ID}/consumers`),
      queryD1(fetchImpl, token, "PRAGMA table_info(agent_task_queue_inbox)"),
      queryD1(fetchImpl, token, "SELECT name FROM d1_migrations ORDER BY name"),
      readTaskState(fetchImpl, token)
    ]);
  ensure(database?.name === DATABASE_NAME && database?.uuid === DATABASE_ID, "Nonprod D1 identity mismatch.");
  ensure(sourceQueue?.queue_name === SOURCE_QUEUE_NAME && sourceQueue?.queue_id === SOURCE_QUEUE_ID,
    "Nonprod source Queue identity mismatch.");
  const dlqs = (queues || []).filter(queue => queue?.queue_name === DLQ_NAME);
  ensure(dlqs.length === 1 && typeof dlqs[0]?.queue_id === "string", "The configured Nonprod DLQ is not unique.");
  const dlqId = dlqs[0].queue_id;
  const dlqMetrics = await cloudflareRequest(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/queues/${dlqId}/metrics`);
  ensure(Number(sourceMetrics?.backlog_count) === 0, "Source Queue is not empty; refusing to replay.");
  ensure(Number(dlqMetrics?.backlog_count) === 2, "DLQ backlog is not exactly two; refusing to replay.");
  ensure(Array.isArray(consumers) && consumers.some(consumer =>
    consumer?.type === "worker" &&
    [consumer?.script, consumer?.script_name].filter(Boolean).length > 0 &&
    [consumer?.script, consumer?.script_name].filter(Boolean).every(name => name === CONSUMER_WORKER)),
  "The expected Nonprod consumer Worker is not attached.");
  const columns = new Set((schema.results || []).map(column => column.name));
  ensure(columns.has("heartbeat_at"), "Inbox heartbeat schema is not ready; apply migration 0008 first.");
  ensure((migrations.results || []).some(row => row.name === "0008_monotonic_queue_inbox_heartbeats.sql"),
    "Migration 0008 is not recorded in the Nonprod migration ledger.");
  ensure(state.agent_role === "system_observer" && state.task_type === "agent_registry_snapshot" &&
    state.status === "queued" && Number(state.attempts) === 0 && state.recovery_state === "ready" &&
    state.event_id === EVENT_ID && state.event_type === EVENT_TYPE &&
    state.dedupe_key === IDEMPOTENCY_KEY && state.delivery_state === "delivered" &&
    Number(state.outbox_attempt_count) === 1 && Number(state.inbox_count) === 0 &&
    state.inbox_event_id === null,
  "Task/outbox/inbox state is not in the exact approved pre-replay state.");
  const persistedPayload = JSON.parse(state.payload_json);
  ensure(persistedPayload.version === 1 && persistedPayload.taskId === TASK_ID &&
    persistedPayload.eventId === EVENT_ID, "Persisted outbox payload identity mismatch.");
  return { dlqId, dlqBacklog: 2, sourceBacklog: 0, taskId: TASK_ID, eventId: EVENT_ID };
}
async function peekPreservedDlq(fetchImpl, token, dlqId) {
  const result = await cloudflareRequest(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/queues/${dlqId}/messages/peek`,
    { method: "POST", body: { batch_size: 10 } });
  return validatePreservedDlqMessages(result?.messages);
}
async function publishOne(fetchImpl, token, envelope, index) {
  const result = await cloudflareRequest(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/queues/${SOURCE_QUEUE_ID}/messages`,
    { method: "POST", body: { body: envelope, content_type: "json" } });
  ensure(result && typeof result === "object", `Replay publish ${index} returned an ambiguous response.`);
  return { publishNumber: index, acceptedResponse: true };
}
async function verifyProcessed(fetchImpl, token, {
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms)),
  maxPolls = 30,
  pollIntervalMs = 2000
} = {}) {
  for (let poll = 0; poll < maxPolls; poll += 1) {
    const state = await readTaskState(fetchImpl, token);
    if (state.status === "failed" || state.status === "cancelled") {
      throw new Error("The consumer reached a terminal non-success state; preserve evidence and do not replay again.");
    }
    if (Number(state.attempts) > 1 || Number(state.inbox_count) > 1) {
      throw new Error("Duplicate task execution or inbox identity detected; preserve evidence and stop.");
    }
    if (state.status === "completed" && Number(state.attempts) === 1 &&
      Number(state.inbox_count) === 1 && state.inbox_state === "processed" &&
      state.outcome === "executed" && state.delivery_state === "delivered") {
      return {
        taskId: state.id,
        taskStatus: state.status,
        taskAttempts: Number(state.attempts),
        inboxCount: Number(state.inbox_count),
        inboxState: state.inbox_state,
        inboxOutcome: state.outcome,
        outboxState: state.delivery_state
      };
    }
    if (poll + 1 < maxPolls) await sleepImpl(pollIntervalMs);
  }
  throw new Error("Replay publishes were accepted but the single-execution result was not observed; do not rerun or resend.");
}
export async function replayPreservedNonprodDlqMessages({
  token,
  confirmation,
  fetchImpl = fetch,
  clock = () => new Date().toISOString(),
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) {
  ensure(typeof token === "string" && token.trim(), "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required.");
  ensure(confirmation === CONFIRMATION, "Explicit DLQ replay confirmation is missing or invalid.");
  const resources = await verifyPreflight(fetchImpl, token);
  const envelope = await peekPreservedDlq(fetchImpl, token, resources.dlqId);
  // Append-only D1 audit fence is written before any Queue publication.
  // It permanently prevents an accidental second replay of this evidence set.
  await recordAuditEvent(fetchImpl, token, "started", {
    targetRunId: TARGET_RUN_ID, messageCount: 2, sourceQueue: SOURCE_QUEUE_NAME,
    deadLetterQueue: DLQ_NAME, originalMessagesPreserved: true
  }, new Date(clock()).toISOString());
  const published = [];
  for (let index = 1; index <= 2; index += 1) {
    published.push(await publishOne(fetchImpl, token, envelope, index));
    await recordAuditEvent(fetchImpl, token, `published_${index}`, {
      targetRunId: TARGET_RUN_ID, publishNumber: index, eventId: EVENT_ID
    }, new Date(clock()).toISOString());
  }
  const verification = await verifyProcessed(fetchImpl, token, { sleepImpl });
  await recordAuditEvent(fetchImpl, token, "completed", {
    targetRunId: TARGET_RUN_ID, verification
  }, new Date(clock()).toISOString());
  return Object.freeze({
    status: "preserved_dlq_messages_replayed_single_execution_verified",
    resources,
    originalDlqMessagesPreserved: true,
    replayedMessageCount: published.length,
    published,
    verification,
    safety: {
      productionAccess: false,
      workerDeployment: false,
      d1Migration: false,
      taskCreation: false,
      taskIdentityChanged: false,
      paidProviders: false,
      publishing: false,
      dlqMessagesPurged: false,
      oneTimeReplayFence: true
    }
  });
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const result = await replayPreservedNonprodDlqMessages({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      confirmation: process.env.DLQ_REPLAY_CONFIRMATION
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Controlled Nonprod DLQ replay failed.");
    process.exitCode = 1;
  }
}
