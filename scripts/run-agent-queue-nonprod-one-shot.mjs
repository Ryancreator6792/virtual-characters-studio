import { createHash, randomBytes } from "node:crypto";

const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_NAME = "vcs-agent-queue-nonprod";
const DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
const QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const CONSUMER_WORKER = "vcs-agent-queue-consumer-nonprod";
const API_BASE = "https://api.cloudflare.com/client/v4";
const CONFIRMATION = "RUN_ONE_NONPROD_QUEUE_SMOKE_TEST";
const IDEMPOTENCY_SCOPE = "nonprod-one-shot-smoke-v1";
const TASK_TYPE = "agent_registry_snapshot";
const AGENT_ROLE = "system_observer";
const EVENT_TYPE = "agent_task_dispatch";
const MAX_MESSAGES = 1;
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
    method,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare returned a non-JSON response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload?.success !== true) {
    throw new Error(`Cloudflare API request failed (HTTP ${response.status}): ${safeErrorDetail(payload)}`);
  }
  return payload.result;
}

async function queryD1(fetchImpl, token, sql, params = []) {
  const result = await cloudflareRequest(
    fetchImpl,
    token,
    `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    { method: "POST", body: { sql, params } }
  );
  assert(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
    "D1 query response shape is invalid.");
  return result[0];
}

async function batchD1(fetchImpl, token, statements) {
  const result = await cloudflareRequest(
    fetchImpl,
    token,
    `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    { method: "POST", body: { batch: statements } }
  );
  assert(Array.isArray(result) && result.length === statements.length &&
    result.every(item => item?.success === true),
  "D1 batch did not complete successfully; no Queue message was published.");
  return result;
}

function validateRunInputs({ token, confirmation, runId }) {
  assert(typeof token === "string" && token.trim().length > 0,
    "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required.");
  assert(confirmation === CONFIRMATION,
    "Explicit one-shot confirmation is missing or invalid.");
  assert(typeof runId === "string" && /^[0-9]{1,20}$/.test(runId) &&
    Number.isSafeInteger(Number(runId)) && Number(runId) > 0,
  "A valid GitHub Actions run ID is required.");
}

async function verifyFixedResources(fetchImpl, token) {
  const [database, queue, consumers, metrics] = await Promise.all([
    cloudflareRequest(fetchImpl, token,
      `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}`),
    cloudflareRequest(fetchImpl, token,
      `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}`),
    cloudflareRequest(fetchImpl, token,
      `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}/consumers`),
    cloudflareRequest(fetchImpl, token,
      `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}/metrics`)
  ]);

  assert(database?.name === DATABASE_NAME && database?.uuid === DATABASE_ID,
    "D1 identity does not match the fixed Nonprod allowlist.");
  assert(queue?.queue_name === QUEUE_NAME && queue?.queue_id === QUEUE_ID,
    "Queue identity does not match the fixed Nonprod allowlist.");
  assert(Array.isArray(consumers),
    "Queue consumer inventory is missing or has an unexpected shape.");
  const activeConsumer = consumers.some(consumer => {
    if (consumer?.type !== "worker") return false;
    const reportedNames = [consumer?.script, consumer?.script_name]
      .filter(name => typeof name === "string" && name.length > 0);
    return reportedNames.length > 0 &&
      reportedNames.every(name => name === CONSUMER_WORKER);
  });
  assert(activeConsumer,
    "The fixed Nonprod consumer Worker is not attached to the Queue; refusing to publish.");
  assert(Number.isFinite(metrics?.backlog_count) && metrics.backlog_count === 0,
    "Queue backlog is non-zero or unavailable; refusing to add a message to an unverified queue.");

  return { database, queue, metrics };
}

async function verifyD1SchemaAndBaseline(fetchImpl, token) {
  const tables = await queryD1(fetchImpl, token, `
    SELECT name FROM sqlite_schema
    WHERE type = 'table'
      AND name IN ('agent_tasks', 'agent_task_events', 'agent_task_outbox', 'agent_task_queue_inbox')
    ORDER BY name
  `);
  const tableNames = (tables.results || []).map(row => row.name);
  assert(JSON.stringify(tableNames) === JSON.stringify([
    "agent_task_events",
    "agent_task_outbox",
    "agent_task_queue_inbox",
    "agent_tasks"
  ]), "Required durable Queue tables are missing or unexpected.");

  const columns = await queryD1(fetchImpl, token, "PRAGMA table_info(agent_tasks)");
  const columnNames = new Set((columns.results || []).map(row => row.name));
  for (const required of ["agent_role", "task_type", "input_data", "status",
    "idempotency_scope", "idempotency_key", "request_fingerprint", "recovery_state"]) {
    assert(columnNames.has(required), `Required Nonprod task column is missing: ${required}.`);
  }

  const taskIndexes = await queryD1(fetchImpl, token, "PRAGMA index_list(agent_tasks)");
  assert((taskIndexes.results || []).some(index =>
    index.name === "idx_agent_tasks_idempotency_scope_key" && Number(index.unique) === 1
  ), "The unique task idempotency index is missing.");

  const outboxIndexes = await queryD1(fetchImpl, token, "PRAGMA index_list(agent_task_outbox)");
  assert((outboxIndexes.results || []).some(index => Number(index.unique) === 1),
    "The unique outbox identity index is missing.");

  const inboxIndexes = await queryD1(fetchImpl, token, "PRAGMA index_list(agent_task_queue_inbox)");
  assert((inboxIndexes.results || []).some(index => Number(index.unique) === 1),
    "The unique inbox deduplication index is missing.");

  const baseline = await queryD1(fetchImpl, token, `
    SELECT id, status FROM agent_tasks WHERE id IN (101, 102, 103, 104) ORDER BY id
  `);
  const expected = [
    { id: 101, status: "queued" },
    { id: 102, status: "processing" },
    { id: 103, status: "completed" },
    { id: 104, status: "failed" }
  ];
  assert(JSON.stringify(baseline.results || []) === JSON.stringify(expected),
    "The four synthetic baseline rows differ from the reviewed Nonprod fixture.");
}

function createIdentities(runId) {
  const eventId = `evt_vcs_oneshot_${runId}`;
  const idempotencyKey = `vcs-agent-queue-one-shot:${runId}`;
  const inputData = JSON.stringify({
    requestedBy: "github_actions_one_shot_smoke",
    purpose: "nonprod_durable_queue_smoke",
    runId
  });
  const fingerprint = createHash("sha256").update(inputData).digest("hex");
  const payloadJson = JSON.stringify({ version: 1 });
  const envelope = {
    eventId,
    taskId: null,
    idempotencyKey,
    eventType: EVENT_TYPE,
    payloadJson
  };
  return { eventId, idempotencyKey, inputData, fingerprint, payloadJson, envelope };
}

async function createSingleSyntheticOutboxTask(fetchImpl, token, runId, now) {
  const identity = createIdentities(runId);
  const statements = [
    {
      sql: `INSERT OR IGNORE INTO agent_tasks
        (agent_role, task_type, input_data, status, priority, attempts, created_at,
         idempotency_scope, idempotency_key, request_fingerprint, recovery_state)
        VALUES (?, ?, ?, 'queued', 5, 0, ?, ?, ?, ?, 'ready')`,
      params: [AGENT_ROLE, TASK_TYPE, identity.inputData, now,
        IDEMPOTENCY_SCOPE, identity.idempotencyKey, identity.fingerprint]
    },
    {
      sql: `INSERT OR IGNORE INTO agent_task_events
        (event_id, task_id, event_type, correlation_id, details_json, created_at)
        SELECT ?, id, ?, ?, ?, ? FROM agent_tasks
        WHERE idempotency_scope = ? AND idempotency_key = ? AND request_fingerprint = ?`,
      params: [identity.eventId, EVENT_TYPE, runId,
        JSON.stringify({ source: "manual_nonprod_one_shot", runId }), now,
        IDEMPOTENCY_SCOPE, identity.idempotencyKey, identity.fingerprint]
    },
    {
      sql: `INSERT OR IGNORE INTO agent_task_outbox
        (event_id, task_id, dedupe_key, event_type, payload_json,
         delivery_state, attempt_count, available_at, created_at)
        SELECT e.event_id, t.id, ?, ?, ?, 'pending', 0, ?, ?
        FROM agent_tasks t
        INNER JOIN agent_task_events e ON e.task_id = t.id
        WHERE t.idempotency_scope = ? AND t.idempotency_key = ?
          AND e.event_id = ? AND e.event_type = ?`,
      params: [identity.idempotencyKey, EVENT_TYPE, identity.payloadJson,
        now, now, IDEMPOTENCY_SCOPE, identity.idempotencyKey,
        identity.eventId, EVENT_TYPE]
    }
  ];

  const results = await batchD1(fetchImpl, token, statements);
  const changes = results.map(item => Number(item?.meta?.changes ?? 0));
  assert(changes[0] === 1 && changes[1] === 1 && changes[2] === 1,
    "This GitHub run ID has already created or partially created a task; refusing to reuse it.");

  const selected = await queryD1(fetchImpl, token, `
    SELECT t.id, t.agent_role, t.task_type, t.status, t.recovery_state,
      o.event_id, o.dedupe_key, o.event_type, o.payload_json, o.delivery_state,
      o.attempt_count
    FROM agent_tasks t
    INNER JOIN agent_task_outbox o ON o.task_id = t.id
    WHERE t.idempotency_scope = ? AND t.idempotency_key = ?
    LIMIT 2
  `, [IDEMPOTENCY_SCOPE, identity.idempotencyKey]);

  assert(Array.isArray(selected.results) && selected.results.length === 1,
    "The synthetic task/outbox identity is missing or ambiguous.");
  const row = selected.results[0];
  assert(Number.isSafeInteger(row.id) && row.id > 0 &&
    row.agent_role === AGENT_ROLE && row.task_type === TASK_TYPE &&
    row.status === "queued" && row.recovery_state === "ready" &&
    row.event_id === identity.eventId && row.dedupe_key === identity.idempotencyKey &&
    row.event_type === EVENT_TYPE && row.payload_json === identity.payloadJson &&
    row.delivery_state === "pending" && row.attempt_count === 0,
  "The persisted task/outbox record differs from the fixed one-shot contract.");

  identity.envelope.taskId = row.id;
  return { ...identity, taskId: row.id };
}

async function claimOutboxOnce(fetchImpl, token, task, now, randomBytesImpl) {
  const leaseToken = randomBytesImpl(24).toString("hex");
  assert(typeof leaseToken === "string" && /^[a-f0-9]{48}$/.test(leaseToken),
    "Secure outbox lease token generation failed.");
  const leaseExpiresAt = new Date(Date.parse(now) + LEASE_MS).toISOString();
  const result = await queryD1(fetchImpl, token, `
    UPDATE agent_task_outbox
    SET delivery_state = 'delivering', attempt_count = 1,
      lease_token = ?, lease_expires_at = ?
    WHERE event_id = ? AND task_id = ? AND dedupe_key = ?
      AND delivery_state = 'pending' AND attempt_count = 0
  `, [leaseToken, leaseExpiresAt, task.eventId, task.taskId, task.idempotencyKey]);
  assert(Number(result?.meta?.changes ?? 0) === 1,
    "The outbox row could not be exclusively claimed; refusing to publish.");
  return { leaseToken, leaseExpiresAt };
}

async function publishExactlyOne(fetchImpl, token, task) {
  const result = await cloudflareRequest(
    fetchImpl,
    token,
    `/accounts/${ACCOUNT_ID}/queues/${QUEUE_ID}/messages`,
    {
      method: "POST",
      body: { body: task.envelope, content_type: "json" }
    }
  );
  assert(result !== null && typeof result === "object",
    "Queue publish response is missing; outcome may be ambiguous.");
  return result;
}

async function acknowledgePublishedOutbox(fetchImpl, token, task, leaseToken, now) {
  const result = await queryD1(fetchImpl, token, `
    UPDATE agent_task_outbox
    SET delivery_state = 'delivered', delivered_at = ?,
      lease_token = NULL, lease_expires_at = NULL
    WHERE event_id = ? AND task_id = ? AND dedupe_key = ?
      AND delivery_state = 'delivering' AND lease_token = ?
  `, [now, task.eventId, task.taskId, task.idempotencyKey, leaseToken]);
  assert(Number(result?.meta?.changes ?? 0) === 1,
    "Queue publish succeeded but the outbox acknowledgement was lost; do not rerun or resend.");
}

async function verifyConsumerCompletion(fetchImpl, token, task, {
  sleepImpl = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  maxPolls = 15,
  pollIntervalMs = 2000
} = {}) {
  for (let attempt = 0; attempt < maxPolls; attempt += 1) {
    const result = await queryD1(fetchImpl, token, `
      SELECT t.status, i.state AS inbox_state, i.outcome, o.delivery_state
      FROM agent_tasks t
      INNER JOIN agent_task_queue_inbox i ON i.task_id = t.id
      INNER JOIN agent_task_outbox o ON o.task_id = t.id AND o.event_id = i.event_id
      WHERE t.id = ? AND i.event_id = ?
      LIMIT 2
    `, [String(task.taskId), task.eventId]);
    const rows = result.results || [];
    if (rows.length > 1) throw new Error("One-shot consumer verification returned ambiguous rows.");
    if (rows.length === 1) {
      const row = rows[0];
      if (row.status === "completed" && row.inbox_state === "processed" &&
          row.outcome === "executed" && row.delivery_state === "delivered") {
        return true;
      }
      if (row.status === "failed" || row.inbox_state === "processed" && row.outcome !== "executed") {
        throw new Error("The Queue consumer reached a terminal non-success state; preserve evidence and do not resend.");
      }
    }
    if (attempt + 1 < maxPolls) await sleepImpl(pollIntervalMs);
  }
  throw new Error("The message was published and the outbox acknowledged, but consumer completion was not observed within the bounded window; do not rerun or resend.");
}

export async function runNonprodAgentQueueOneShot({
  token,
  confirmation,
  runId,
  fetchImpl = fetch,
  clock = () => new Date().toISOString(),
  randomBytesImpl = randomBytes,
  sleepImpl = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
} = {}) {
  validateRunInputs({ token, confirmation, runId });
  assert(typeof fetchImpl === "function" && typeof clock === "function",
    "Trusted fetch and clock functions are required.");

  const now = new Date(clock()).toISOString();
  await verifyFixedResources(fetchImpl, token);
  await verifyD1SchemaAndBaseline(fetchImpl, token);

  const task = await createSingleSyntheticOutboxTask(fetchImpl, token, runId, now);
  const lease = await claimOutboxOnce(fetchImpl, token, task, now, randomBytesImpl);

  // No retry is performed after this point. A transport error may mean that
  // Cloudflare accepted the message even if the client did not receive a reply.
  await publishExactlyOne(fetchImpl, token, task);
  const acknowledgedAt = new Date(clock()).toISOString();
  await acknowledgePublishedOutbox(fetchImpl, token, task, lease.leaseToken, acknowledgedAt);
  await verifyConsumerCompletion(fetchImpl, token, task, { sleepImpl });

  return Object.freeze({
    status: "published_acknowledged_and_consumer_completed",
    accountId: ACCOUNT_ID,
    databaseName: DATABASE_NAME,
    queueName: QUEUE_NAME,
    consumerWorker: CONSUMER_WORKER,
    messageCount: MAX_MESSAGES,
    runId,
    taskId: task.taskId,
    eventId: task.eventId,
    idempotencyKey: task.idempotencyKey
  });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const result = await runNonprodAgentQueueOneShot({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      confirmation: process.env.ONE_SHOT_CONFIRMATION,
      runId: process.env.GITHUB_RUN_ID
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "One-shot smoke test failed.");
    process.exitCode = 1;
  }
}
