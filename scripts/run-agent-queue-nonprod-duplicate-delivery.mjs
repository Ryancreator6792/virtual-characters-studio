import { createHash, randomBytes } from "node:crypto";

const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_NAME = "vcs-agent-queue-nonprod";
const DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
const QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const CONSUMER_WORKER = "vcs-agent-queue-consumer-nonprod";
const API_BASE = "https://api.cloudflare.com/client/v4";
const CONFIRMATION = "RUN_TWO_IDENTICAL_NONPROD_QUEUE_DELIVERIES";
const IDEMPOTENCY_SCOPE = "nonprod-duplicate-delivery-smoke-v1";
const TASK_TYPE = "agent_registry_snapshot";
const AGENT_ROLE = "system_observer";
const EVENT_TYPE = "agent_task_dispatch";
const MESSAGE_COUNT = 2;
const REQUEST_TIMEOUT_MS = 20_000;
const LEASE_MS = 5 * 60_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function safeErrorDetail(payload) {
  return Array.isArray(payload?.errors)
    ? payload.errors.map(item => item?.message || item?.code || "Cloudflare API error").join("; ")
    : "Unknown Cloudflare API error";
}
async function cloudflareRequest(fetchImpl, token, path, { method = "GET", body } = {}) {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    method, redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error(`Cloudflare returned a non-JSON response (HTTP ${response.status}).`); }
  if (!response.ok || payload?.success !== true) {
    throw new Error(`Cloudflare API request failed (HTTP ${response.status}): ${safeErrorDetail(payload)}`);
  }
  return payload.result;
}
async function queryD1(fetchImpl, token, sql, params = []) {
  const result = await cloudflareRequest(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    { method: "POST", body: { sql, params } });
  assert(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
    "D1 query response shape is invalid.");
  return result[0];
}
async function batchD1(fetchImpl, token, statements) {
  const result = await cloudflareRequest(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    { method: "POST", body: { batch: statements } });
  assert(Array.isArray(result) && result.length === statements.length &&
    result.every(item => item?.success === true),
    "D1 batch did not complete successfully; no Queue message was published.");
  return result;
}
function validateInputs({ token, confirmation, runId }) {
  assert(typeof token === "string" && token.trim(), "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required.");
  assert(confirmation === CONFIRMATION, "Explicit duplicate-delivery confirmation is missing or invalid.");
  assert(typeof runId === "string" && /^[0-9]{1,20}$/.test(runId) &&
    Number.isSafeInteger(Number(runId)) && Number(runId) > 0,
    "A valid GitHub Actions run ID is required.");
}
async function verifyFixedResources(fetchImpl, token) {
  // The account ID is pinned in every API path; avoid requiring broader Account Read scope.
  const [database, queue, consumers, metrics] = await Promise.all([
    cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}`),
    cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}`),
    cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}/consumers`),
    cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}/metrics`)
  ]);
  assert(database?.name === DATABASE_NAME && database?.uuid === DATABASE_ID,
    "D1 identity does not match the fixed Nonprod allowlist.");
  assert(queue?.queue_name === QUEUE_NAME && queue?.queue_id === QUEUE_ID,
    "Queue identity does not match the fixed Nonprod allowlist.");
  assert(Array.isArray(consumers), "Queue consumer inventory is missing or has an unexpected shape.");
  const attached = consumers.some(consumer => {
    if (consumer?.type !== "worker") return false;
    const names = [consumer?.script, consumer?.script_name]
      .filter(name => typeof name === "string" && name.length > 0);
    return names.length > 0 && names.every(name => name === CONSUMER_WORKER);
  });
  assert(attached, "The fixed Nonprod consumer Worker is not attached to the Queue; refusing to publish.");
  assert(Number.isFinite(metrics?.backlog_count) && metrics.backlog_count === 0,
    "Queue backlog is non-zero or unavailable; refusing to add messages to an unverified queue.");
  return { accountId: ACCOUNT_ID, databaseName: database.name, queueName: queue.queue_name };
}
async function verifySchemaAndBaseline(fetchImpl, token) {
  const tables = await queryD1(fetchImpl, token, `
    SELECT name FROM sqlite_schema WHERE type = 'table'
      AND name IN ('agent_tasks', 'agent_task_events', 'agent_task_outbox', 'agent_task_queue_inbox')
    ORDER BY name
  `);
  assert(JSON.stringify((tables.results || []).map(row => row.name)) === JSON.stringify([
    "agent_task_events", "agent_task_outbox", "agent_task_queue_inbox", "agent_tasks"
  ]), "Required durable Queue tables are missing or unexpected.");
  const columns = await queryD1(fetchImpl, token, "PRAGMA table_info(agent_tasks)");
  const names = new Set((columns.results || []).map(row => row.name));
  for (const required of ["agent_role", "task_type", "input_data", "status", "attempts",
    "idempotency_scope", "idempotency_key", "request_fingerprint", "recovery_state"]) {
    assert(names.has(required), `Required Nonprod task column is missing: ${required}.`);
  }
  const inboxColumns = await queryD1(fetchImpl, token, "PRAGMA table_info(agent_task_queue_inbox)");
  assert((inboxColumns.results || []).some(column => column.name === "heartbeat_at"),
    "Required Nonprod Queue inbox heartbeat_at column is missing; apply migration 0008 before publishing.");
  const effectJournalMigration = await queryD1(fetchImpl, token,
    "SELECT name FROM d1_migrations WHERE name = ? LIMIT 1",
    ["0009_durable_agent_task_effect_journal.sql"]);
  assert((effectJournalMigration.results || []).length === 1,
    "Required Nonprod migration 0009 is not recorded in the D1 migration ledger; refusing to publish.");

  const effectObjects = await queryD1(fetchImpl, token, `
    SELECT name FROM sqlite_schema WHERE name IN (
      'agent_task_effects', 'agent_task_effect_events',
      'idx_agent_task_effects_task_state', 'idx_agent_task_effect_events_task_created',
      'agent_task_effects_identity_immutable', 'agent_task_effects_valid_transition',
      'agent_task_effects_append_insert_event', 'agent_task_effects_append_transition_event',
      'agent_task_effect_events_block_update', 'agent_task_effect_events_block_delete'
    ) ORDER BY name
  `);
  assert((effectObjects.results || []).length === 10,
    "Required Nonprod durable effect journal schema is incomplete; apply migration 0009 before publishing.");
  const taskIndexes = await queryD1(fetchImpl, token, "PRAGMA index_list(agent_tasks)");
  assert((taskIndexes.results || []).some(index =>
    index.name === "idx_agent_tasks_idempotency_scope_key" && Number(index.unique) === 1),
    "The unique task idempotency index is missing.");
  for (const table of ["agent_task_outbox", "agent_task_queue_inbox"]) {
    const indexes = await queryD1(fetchImpl, token, `PRAGMA index_list(${table})`);
    assert((indexes.results || []).some(index => Number(index.unique) === 1),
      `The unique ${table} identity index is missing.`);
  }
  const baseline = await queryD1(fetchImpl, token, `
    SELECT id, status FROM agent_tasks WHERE id IN (101, 102, 103, 104) ORDER BY id
  `);
  const expected = [
    { id: 101, status: "queued" }, { id: 102, status: "processing" },
    { id: 103, status: "completed" }, { id: 104, status: "failed" }
  ];
  assert(JSON.stringify(baseline.results || []) === JSON.stringify(expected),
    "The four synthetic baseline rows differ from the reviewed Nonprod fixture.");
}
function createIdentity(runId) {
  const eventId = `evt_vcs_duplicate_${runId}`;
  const idempotencyKey = `vcs-agent-queue-duplicate-delivery:${runId}`;
  const inputData = JSON.stringify({
    requestedBy: "github_actions_duplicate_delivery_smoke",
    purpose: "nonprod_duplicate_queue_delivery",
    runId
  });
  const fingerprint = createHash("sha256").update(inputData).digest("hex");
  return {
    eventId, idempotencyKey, inputData, fingerprint
  };
}
async function createTaskAndOutbox(fetchImpl, token, runId, now) {
  const identity = createIdentity(runId);
  const statements = [
    { sql: `INSERT OR IGNORE INTO agent_tasks
      (agent_role, task_type, input_data, status, priority, attempts, created_at,
       idempotency_scope, idempotency_key, request_fingerprint, recovery_state)
      VALUES (?, ?, ?, 'queued', 5, 0, ?, ?, ?, ?, 'ready')`,
      params: [AGENT_ROLE, TASK_TYPE, identity.inputData, now, IDEMPOTENCY_SCOPE,
        identity.idempotencyKey, identity.fingerprint] },
    { sql: `INSERT OR IGNORE INTO agent_task_events
      (event_id, task_id, event_type, correlation_id, details_json, created_at)
      SELECT ?, id, ?, ?, ?, ? FROM agent_tasks
      WHERE idempotency_scope = ? AND idempotency_key = ? AND request_fingerprint = ?`,
      params: [identity.eventId, EVENT_TYPE, runId,
        JSON.stringify({ source: "manual_nonprod_duplicate_delivery", runId }), now,
        IDEMPOTENCY_SCOPE, identity.idempotencyKey, identity.fingerprint] },
    { sql: `INSERT OR IGNORE INTO agent_task_outbox
      (event_id, task_id, dedupe_key, event_type, payload_json,
       delivery_state, attempt_count, available_at, created_at)
      SELECT e.event_id, t.id, ?, ?, json_object('version', 1, 'taskId', t.id, 'eventId', e.event_id), 'pending', 0, ?, ?
      FROM agent_tasks t INNER JOIN agent_task_events e ON e.task_id = t.id
      WHERE t.idempotency_scope = ? AND t.idempotency_key = ?
        AND e.event_id = ? AND e.event_type = ?`,
      params: [identity.idempotencyKey, EVENT_TYPE, now, now,
        IDEMPOTENCY_SCOPE, identity.idempotencyKey, identity.eventId, EVENT_TYPE] }
  ];
  const results = await batchD1(fetchImpl, token, statements);
  const changes = results.map(item => Number(item?.meta?.changes ?? 0));
  assert(changes[0] === 1 && changes[1] === 1 && changes[2] === 1,
    "This GitHub run ID already owns a task or partial record; refusing to reuse it.");
  const selected = await queryD1(fetchImpl, token, `
    SELECT t.id, t.agent_role, t.task_type, t.status, t.recovery_state,
      o.event_id, o.dedupe_key, o.event_type, o.payload_json, o.delivery_state, o.attempt_count
    FROM agent_tasks t INNER JOIN agent_task_outbox o ON o.task_id = t.id
    WHERE t.idempotency_scope = ? AND t.idempotency_key = ? LIMIT 2
  `, [IDEMPOTENCY_SCOPE, identity.idempotencyKey]);
  assert(Array.isArray(selected.results) && selected.results.length === 1,
    "The synthetic task/outbox identity is missing or ambiguous.");
  const row = selected.results[0];
  let payload;
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    throw new Error("The persisted outbox payload is not valid JSON.");
  }
  const payloadKeys = Object.keys(payload || {}).sort();
  assert(Number.isSafeInteger(row.id) && row.id > 0 && row.agent_role === AGENT_ROLE &&
    row.task_type === TASK_TYPE && row.status === "queued" && row.recovery_state === "ready" &&
    row.event_id === identity.eventId && row.dedupe_key === identity.idempotencyKey &&
    row.event_type === EVENT_TYPE &&
    JSON.stringify(payloadKeys) === JSON.stringify(["eventId", "taskId", "version"]) &&
    payload.version === 1 && payload.taskId === row.id && payload.eventId === identity.eventId &&
    row.delivery_state === "pending" && Number(row.attempt_count) === 0,
    "The persisted task/outbox record differs from the fixed duplicate-delivery contract.");
  return { ...identity, taskId: row.id, envelope: {
    eventId: identity.eventId, taskId: row.id, idempotencyKey: identity.idempotencyKey,
    eventType: EVENT_TYPE, payloadJson: row.payload_json
  } };
}
async function claimOutboxOnce(fetchImpl, token, task, now, randomBytesImpl) {
  const leaseToken = randomBytesImpl(24).toString("hex");
  assert(typeof leaseToken === "string" && /^[a-f0-9]{48}$/.test(leaseToken),
    "Secure outbox lease token generation failed.");
  const expires = new Date(Date.parse(now) + LEASE_MS).toISOString();
  const result = await queryD1(fetchImpl, token, `
    UPDATE agent_task_outbox SET delivery_state = 'delivering', attempt_count = 1,
      lease_token = ?, lease_expires_at = ?
    WHERE event_id = ? AND task_id = ? AND dedupe_key = ?
      AND delivery_state = 'pending' AND attempt_count = 0
  `, [leaseToken, expires, task.eventId, task.taskId, task.idempotencyKey]);
  assert(Number(result?.meta?.changes ?? 0) === 1,
    "The outbox row could not be exclusively claimed; refusing to publish.");
  return leaseToken;
}
async function publishSameEnvelopeTwice(fetchImpl, token, task) {
  const requestBody = { body: task.envelope, content_type: "json" };
  const serialized = JSON.stringify(requestBody);
  const responses = [];
  for (let index = 0; index < MESSAGE_COUNT; index += 1) {
    // Deliberately no retry: a transport error may mean Cloudflare accepted this message.
    const result = await cloudflareRequest(fetchImpl, token,
      `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}/messages`,
      { method: "POST", body: requestBody });
    assert(result !== null && typeof result === "object",
      `Queue publish ${index + 1} returned an ambiguous response; stop without retry.`);
    assert(JSON.stringify(requestBody) === serialized,
      "Immutable Queue envelope changed between duplicate publishes.");
    responses.push({
      publishNumber: index + 1,
      acceptedResponse: true,
      messageId: typeof result.message_id === "string" ? result.message_id :
        typeof result.messageId === "string" ? result.messageId : null
    });
  }
  return responses;
}
async function acknowledgeOutbox(fetchImpl, token, task, leaseToken, now) {
  const result = await queryD1(fetchImpl, token, `
    UPDATE agent_task_outbox SET delivery_state = 'delivered', delivered_at = ?,
      lease_token = NULL, lease_expires_at = NULL
    WHERE event_id = ? AND task_id = ? AND dedupe_key = ?
      AND delivery_state = 'delivering' AND lease_token = ?
  `, [now, task.eventId, task.taskId, task.idempotencyKey, leaseToken]);
  assert(Number(result?.meta?.changes ?? 0) === 1,
    "Both Queue publishes returned, but outbox acknowledgement was lost; do not rerun or resend.");
}
async function readFinalState(fetchImpl, token, task) {
  const result = await queryD1(fetchImpl, token, `
    SELECT t.id, t.status, t.attempts,
      (SELECT COUNT(*) FROM agent_tasks x
        WHERE x.idempotency_scope = ? AND x.idempotency_key = ?) AS task_count,
      (SELECT COUNT(*) FROM agent_task_events e WHERE e.event_id = ?) AS event_count,
      (SELECT COUNT(*) FROM agent_task_outbox o
        WHERE o.event_id = ? AND o.task_id = ? AND o.dedupe_key = ?) AS outbox_count,
      (SELECT COUNT(*) FROM agent_task_queue_inbox i
        WHERE i.event_id = ? AND i.idempotency_key = ?) AS inbox_count,
      i.state AS inbox_state, i.outcome, o.delivery_state
    FROM agent_tasks t
    LEFT JOIN agent_task_queue_inbox i ON i.task_id = t.id AND i.event_id = ?
    LEFT JOIN agent_task_outbox o ON o.task_id = t.id AND o.event_id = ?
    WHERE t.id = ? LIMIT 2
  `, [IDEMPOTENCY_SCOPE, task.idempotencyKey, task.eventId,
    task.eventId, task.taskId, task.idempotencyKey, task.eventId, task.idempotencyKey,
    task.eventId, task.eventId, task.taskId]);
  return result.results || [];
}
async function verifyCompletion(fetchImpl, token, task, {
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms)),
  maxPolls = 20, pollIntervalMs = 2000
} = {}) {
  for (let poll = 0; poll < maxPolls; poll += 1) {
    const rows = await readFinalState(fetchImpl, token, task);
    assert(rows.length <= 1, "Final duplicate-delivery query returned ambiguous task rows.");
    if (rows.length === 1) {
      const row = rows[0];
      const counts = ["task_count", "event_count", "outbox_count", "inbox_count"];
      if (counts.some(key => Number(row[key]) > 1)) {
        throw new Error("Duplicate durable identity detected; preserve evidence and stop.");
      }
      if (row.status === "failed" || row.status === "cancelled") {
        throw new Error("Consumer reached a terminal non-success state; preserve evidence and do not resend.");
      }
      if (row.status === "completed" && Number(row.attempts) === 1 &&
          Number(row.task_count) === 1 && Number(row.event_count) === 1 &&
          Number(row.outbox_count) === 1 && Number(row.inbox_count) === 1 &&
          row.inbox_state === "processed" && row.outcome === "executed" &&
          row.delivery_state === "delivered") {
        return {
          taskCount: Number(row.task_count), eventCount: Number(row.event_count),
          outboxCount: Number(row.outbox_count), inboxCount: Number(row.inbox_count),
          taskAttempts: Number(row.attempts), taskStatus: row.status,
          inboxState: row.inbox_state, inboxOutcome: row.outcome,
          outboxState: row.delivery_state
        };
      }
      if (Number(row.attempts) > 1 || Number(row.inbox_count) > 1) {
        throw new Error("Duplicate execution or inbox identity detected; preserve evidence and stop.");
      }
    }
    if (poll + 1 < maxPolls) await sleepImpl(pollIntervalMs);
  }
  throw new Error("Two publishes completed but the expected deduplicated consumer result was not observed; do not rerun or resend.");
}
export async function runNonprodDuplicateQueueDelivery({
  token, confirmation, runId, fetchImpl = fetch,
  clock = () => new Date().toISOString(), randomBytesImpl = randomBytes,
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) {
  validateInputs({ token, confirmation, runId });
  assert(typeof fetchImpl === "function" && typeof clock === "function",
    "Trusted fetch and clock functions are required.");
  const now = new Date(clock()).toISOString();
  const resources = await verifyFixedResources(fetchImpl, token);
  await verifySchemaAndBaseline(fetchImpl, token);
  const task = await createTaskAndOutbox(fetchImpl, token, runId, now);
  const leaseToken = await claimOutboxOnce(fetchImpl, token, task, now, randomBytesImpl);
  const publishResponses = await publishSameEnvelopeTwice(fetchImpl, token, task);
  await acknowledgeOutbox(fetchImpl, token, task, leaseToken, new Date(clock()).toISOString());
  const verification = await verifyCompletion(fetchImpl, token, task, { sleepImpl });
  return Object.freeze({
    status: "duplicate_delivery_deduplicated_single_execution",
    ...resources, consumerWorker: CONSUMER_WORKER, messageCount: MESSAGE_COUNT,
    runId, taskId: task.taskId, eventId: task.eventId,
    idempotencyKey: task.idempotencyKey, publishResponses, verification
  });
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const result = await runNonprodDuplicateQueueDelivery({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      confirmation: process.env.DUPLICATE_DELIVERY_CONFIRMATION,
      runId: process.env.GITHUB_RUN_ID
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Duplicate-delivery smoke test failed.");
    process.exitCode = 1;
  }
}
