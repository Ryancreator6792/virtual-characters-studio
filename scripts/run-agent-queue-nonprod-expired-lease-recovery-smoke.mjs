import { createHash, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

export const NONPROD = Object.freeze({
  accountId: "a1e4daaab4f7530b73066d440323d390",
  databaseId: "436b1bbd-a360-40f4-9777-eb7c550e0c61",
  databaseName: "vcs-agent-queue-nonprod",
  queueId: "3cf20668c6ad4f439e8e245fc44b9d4e",
  queueName: "vcs-agent-task-dispatch-nonprod",
  consumerWorker: "vcs-agent-queue-consumer-nonprod",
  dlqName: "vcs-agent-task-dispatch-nonprod-dlq"
});
const API = "https://api.cloudflare.com/client/v4";
const CONFIRMATION = "RUN_NONPROD_EXPIRED_LEASE_RECOVERY_SMOKE";
const SCOPE = "nonprod-expired-lease-recovery-smoke-v1";
const TASK_TYPE = "agent_registry_snapshot";
const AGENT_ROLE = "system_observer";
const EVENT_TYPE = "agent_task_dispatch";
const REQUEST_TIMEOUT_MS = 20000;
const POLL_COUNT = 25;
const POLL_INTERVAL_MS = 2000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
function safeError(payload) {
  return Array.isArray(payload?.errors)
    ? payload.errors.map(item => item?.message || item?.code || "Cloudflare API error").join("; ")
    : "Unknown Cloudflare API error";
}
async function request(fetchImpl, token, path, { method = "GET", body } = {}) {
  const response = await fetchImpl(`${API}${path}`, {
    method, redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error(`Cloudflare returned non-JSON response (HTTP ${response.status}).`); }
  assert(response.ok && payload?.success === true,
    `Cloudflare API request failed (HTTP ${response.status}): ${safeError(payload)}`);
  return payload.result;
}
async function query(fetchImpl, token, sql, params = []) {
  const result = await request(fetchImpl, token,
    `/accounts/${NONPROD.accountId}/d1/database/${NONPROD.databaseId}/query`,
    { method: "POST", body: { sql, params } });
  assert(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
    "D1 query response was incomplete.");
  return result[0];
}
async function batch(fetchImpl, token, statements) {
  const result = await request(fetchImpl, token,
    `/accounts/${NONPROD.accountId}/d1/database/${NONPROD.databaseId}/query`,
    { method: "POST", body: { batch: statements } });
  assert(Array.isArray(result) && result.length === statements.length &&
    result.every(item => item?.success === true),
    "D1 batch failed; no Queue message was published.");
  return result;
}
function validateInputs({ token, confirmation, runId }) {
  assert(typeof token === "string" && token.trim(),
    "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required.");
  assert(confirmation === CONFIRMATION, "Explicit recovery-smoke confirmation is missing.");
  assert(typeof runId === "string" && /^[1-9][0-9]{0,19}$/.test(runId),
    "A valid GitHub Actions run ID is required.");
}
function count(metrics, label) {
  const value = Number(metrics?.backlog_count);
  assert(Number.isSafeInteger(value) && value >= 0, `${label} backlog metrics are unavailable.`);
  return value;
}
async function verifyResources(fetchImpl, token) {
  const [database, queue, consumers, sourceMetrics, queueInventory] = await Promise.all([
    request(fetchImpl, token, `/accounts/${NONPROD.accountId}/d1/database/${NONPROD.databaseId}`),
    request(fetchImpl, token, `/accounts/${NONPROD.accountId}/queues/${NONPROD.queueId}`),
    request(fetchImpl, token, `/accounts/${NONPROD.accountId}/queues/${NONPROD.queueId}/consumers`),
    request(fetchImpl, token, `/accounts/${NONPROD.accountId}/queues/${NONPROD.queueId}/metrics`),
    request(fetchImpl, token, `/accounts/${NONPROD.accountId}/queues?page=1&per_page=100`)
  ]);
  assert(database?.uuid === NONPROD.databaseId && database?.name === NONPROD.databaseName,
    "Pinned Nonprod D1 identity mismatch.");
  assert(queue?.queue_id === NONPROD.queueId && queue?.queue_name === NONPROD.queueName,
    "Pinned Nonprod Queue identity mismatch.");
  assert(Array.isArray(consumers) && consumers.some(item =>
    item?.type === "worker" &&
    [item?.script, item?.script_name].filter(Boolean).length > 0 &&
    [item?.script, item?.script_name].filter(Boolean).every(name => name === NONPROD.consumerWorker)),
    "Expected dedicated Nonprod consumer is not attached.");
  assert(count(sourceMetrics, "Source Queue") === 0,
    "Source Queue backlog is non-zero; refusing to publish.");
  assert(Array.isArray(queueInventory), "Queue inventory is unavailable.");
  const dlqs = queueInventory.filter(item => item?.queue_name === NONPROD.dlqName);
  assert(dlqs.length === 1, "Expected Nonprod DLQ did not resolve exactly once.");
  const dlqId = dlqs[0]?.queue_id ?? dlqs[0]?.id;
  assert(typeof dlqId === "string" && /^[a-f0-9]{32}$/i.test(dlqId), "Nonprod DLQ ID is invalid.");
  const dlqMetrics = await request(fetchImpl, token,
    `/accounts/${NONPROD.accountId}/queues/${dlqId}/metrics`);
  return {
    database: database.name,
    queue: queue.queue_name,
    dlqId,
    sourceBacklogBefore: count(sourceMetrics, "Source Queue"),
    dlqBacklogBefore: count(dlqMetrics, "DLQ")
  };
}
async function verifySchema(fetchImpl, token) {
  const ledger = await query(fetchImpl, token, "SELECT name FROM d1_migrations ORDER BY name");
  const names = new Set((ledger.results || []).map(row => row.name));
  for (const name of [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0007_durable_agent_task_queue_inbox.sql",
    "0008_monotonic_queue_inbox_heartbeats.sql",
    "0009_durable_agent_task_effect_journal.sql",
    "0010_durable_task_recovery_audit.sql",
    "0011_atomic_recovery_audit_transition.sql"
  ]) assert(names.has(name), `Required Nonprod migration is missing: ${name}`);
  const objects = await query(fetchImpl, token, `
    SELECT name FROM sqlite_schema WHERE name IN (
      'agent_task_recovery_audit', 'agent_task_effects', 'agent_task_effect_events'
    ) ORDER BY name
  `);
  assert((objects.results || []).length === 3, "Recovery audit/effect journal schema is incomplete.");
  const columns = await query(fetchImpl, token, "PRAGMA table_info(agent_tasks)");
  const required = new Set((columns.results || []).map(item => item.name));
  for (const name of ["recovery_transition_id", "lease_token", "lease_expires_at",
    "lease_generation", "heartbeat_at", "recovery_state", "idempotency_scope",
    "idempotency_key", "request_fingerprint"]) {
    assert(required.has(name), `Required task column is missing: ${name}`);
  }
}
function identities(runId) {
  const suffix = runId;
  const candidateKey = `candidate:${suffix}`;
  const triggerKey = `trigger:${suffix}`;
  const candidateInput = JSON.stringify({
    requestedBy: "github_actions_recovery_smoke",
    purpose: "controlled_expired_lease_recovery_candidate",
    runId
  });
  const triggerInput = JSON.stringify({
    requestedBy: "github_actions_recovery_smoke",
    purpose: "read_only_queue_event_to_trigger_recovery_pass",
    runId
  });
  return {
    candidateKey, triggerKey, candidateInput, triggerInput,
    candidateFingerprint: sha256(candidateInput),
    triggerFingerprint: sha256(triggerInput),
    eventId: `evt_vcs_recovery_${runId}`
  };
}
async function createSyntheticTasks(fetchImpl, token, runId, now, leaseToken) {
  const id = identities(runId);
  const expiredAt = new Date(Date.parse(now) - 120000).toISOString();
  const statements = [
    {
      sql: `INSERT INTO agent_tasks
        (agent_role, task_type, input_data, status, priority, attempts, created_at,
         started_at, idempotency_scope, idempotency_key, request_fingerprint,
         lease_token, lease_expires_at, heartbeat_at, lease_generation, recovery_state)
        VALUES (?, ?, ?, 'processing', 5, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'ready')`,
      params: [AGENT_ROLE, TASK_TYPE, id.candidateInput, now, now, SCOPE,
        id.candidateKey, id.candidateFingerprint, leaseToken, expiredAt, expiredAt]
    },
    {
      sql: `INSERT INTO agent_tasks
        (agent_role, task_type, input_data, status, priority, attempts, created_at,
         idempotency_scope, idempotency_key, request_fingerprint, recovery_state)
        VALUES (?, ?, ?, 'queued', 5, 0, ?, ?, ?, ?, 'ready')`,
      params: [AGENT_ROLE, TASK_TYPE, id.triggerInput, now, SCOPE, id.triggerKey, id.triggerFingerprint]
    },
    {
      sql: `INSERT INTO agent_task_events
        (event_id, task_id, event_type, correlation_id, details_json, created_at)
        SELECT ?, id, ?, ?, ?, ? FROM agent_tasks
        WHERE idempotency_scope = ? AND idempotency_key = ? AND request_fingerprint = ?`,
      params: [id.eventId, EVENT_TYPE, runId,
        JSON.stringify({ source: "manual_nonprod_expired_lease_recovery_smoke", runId }),
        now, SCOPE, id.triggerKey, id.triggerFingerprint]
    },
    {
      sql: `INSERT INTO agent_task_outbox
        (event_id, task_id, dedupe_key, event_type, payload_json,
         delivery_state, attempt_count, available_at, created_at)
        SELECT e.event_id, t.id, ?, ?, json_object('version', 1, 'taskId', t.id, 'eventId', e.event_id),
          'pending', 0, ?, ?
        FROM agent_tasks t INNER JOIN agent_task_events e ON e.task_id = t.id
        WHERE t.idempotency_scope = ? AND t.idempotency_key = ?
          AND e.event_id = ? AND e.event_type = ?`,
      params: [id.triggerKey, EVENT_TYPE, now, now, SCOPE, id.triggerKey, id.eventId, EVENT_TYPE]
    }
  ];
  const results = await batch(fetchImpl, token, statements);
  assert(results.every(item => Number(item?.meta?.changes ?? 0) === 1),
    "Synthetic task/outbox creation was incomplete; no Queue message was published.");
  const selected = await query(fetchImpl, token, `
    SELECT id, agent_role, task_type, status, recovery_state, lease_token,
      lease_generation, lease_expires_at, idempotency_key
    FROM agent_tasks WHERE idempotency_scope = ? AND idempotency_key IN (?, ?)
    ORDER BY id
  `, [SCOPE, id.candidateKey, id.triggerKey]);
  assert(selected.results?.length === 2, "Synthetic candidate/trigger task identity is ambiguous.");
  const candidate = selected.results.find(row => row.idempotency_key === id.candidateKey);
  const trigger = selected.results.find(row => row.idempotency_key === id.triggerKey);
  assert(candidate?.status === "processing" && candidate.recovery_state === "ready" &&
    candidate.lease_token === leaseToken && candidate.lease_generation === 1 &&
    Date.parse(candidate.lease_expires_at) < Date.parse(now),
    "Expired-lease candidate did not match the reviewed recovery contract.");
  assert(trigger?.status === "queued" && trigger.recovery_state === "ready" &&
    trigger.agent_role === AGENT_ROLE && trigger.task_type === TASK_TYPE,
    "Read-only trigger task did not match the allowlisted observer contract.");
  return { candidateTaskId: candidate.id, triggerTaskId: trigger.id, ...id, expiredAt };
}
async function publishTrigger(fetchImpl, token, task, now) {
  const leaseToken = randomBytes(24).toString("hex");
  const claimed = await query(fetchImpl, token, `
    UPDATE agent_task_outbox SET delivery_state = 'delivering', attempt_count = 1,
      lease_token = ?, lease_expires_at = ?
    WHERE event_id = ? AND task_id = ? AND dedupe_key = ?
      AND delivery_state = 'pending' AND attempt_count = 0
  `, [leaseToken, new Date(Date.parse(now) + 300000).toISOString(),
    task.eventId, task.triggerTaskId, task.triggerKey]);
  assert(Number(claimed.meta?.changes ?? 0) === 1, "Trigger outbox could not be exclusively claimed.");
  const envelope = {
    eventId: task.eventId,
    taskId: task.triggerTaskId,
    idempotencyKey: task.triggerKey,
    eventType: EVENT_TYPE,
    payloadJson: JSON.stringify({ version: 1, taskId: task.triggerTaskId, eventId: task.eventId })
  };
  // A single publish, with no retry: an ambiguous transport result must never be resent.
  await request(fetchImpl, token,
    `/accounts/${NONPROD.accountId}/queues/${NONPROD.queueId}/messages`,
    { method: "POST", body: { body: envelope, content_type: "json" } });
  const acknowledged = await query(fetchImpl, token, `
    UPDATE agent_task_outbox SET delivery_state = 'delivered', delivered_at = ?,
      lease_token = NULL, lease_expires_at = NULL
    WHERE event_id = ? AND task_id = ? AND dedupe_key = ?
      AND delivery_state = 'delivering' AND lease_token = ?
  `, [new Date().toISOString(), task.eventId, task.triggerTaskId, task.triggerKey, leaseToken]);
  assert(Number(acknowledged.meta?.changes ?? 0) === 1,
    "Queue accepted the trigger but outbox acknowledgement failed; preserve evidence and do not resend.");
}
async function inspectFinal(fetchImpl, token, resources, task, {
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms)),
  maxPolls = POLL_COUNT
} = {}) {
  for (let index = 0; index < maxPolls; index += 1) {
    const state = await query(fetchImpl, token, `
      SELECT
        c.id AS candidate_id, c.status AS candidate_status,
        c.recovery_state, c.lease_generation, c.lease_token,
        c.lease_expires_at, c.next_attempt_at,
        (SELECT COUNT(*) FROM agent_task_recovery_audit a WHERE a.task_id = c.id) AS audit_count,
        a.event_id AS audit_event_id, a.decision AS audit_decision, a.reason_code,
        t.id AS trigger_id, t.status AS trigger_status, t.attempts AS trigger_attempts,
        o.delivery_state AS trigger_outbox_state,
        i.state AS trigger_inbox_state, i.outcome AS trigger_inbox_outcome
      FROM agent_tasks c
      JOIN agent_tasks t ON t.id = ?
      LEFT JOIN agent_task_recovery_audit a ON a.task_id = c.id
      LEFT JOIN agent_task_outbox o ON o.task_id = t.id AND o.event_id = ?
      LEFT JOIN agent_task_queue_inbox i ON i.task_id = t.id AND i.event_id = ?
      WHERE c.id = ? LIMIT 2
    `, [task.triggerTaskId, task.eventId, task.eventId, task.candidateTaskId]);
    assert(state.results?.length <= 1, "Recovery evidence query returned ambiguous rows.");
    const row = state.results?.[0];
    if (row && row.candidate_status === "queued" && row.recovery_state === "retry_wait" &&
        Number(row.lease_generation) === 2 && row.lease_token === null &&
        row.lease_expires_at === null && row.audit_count === 1 &&
        row.audit_decision === "reclaim_ready" &&
        row.reason_code === "expired_lease_requires_side_effect_journal_and_retry_policy" &&
        row.trigger_status === "completed" && Number(row.trigger_attempts) === 1 &&
        row.trigger_outbox_state === "delivered" &&
        row.trigger_inbox_state === "processed" && row.trigger_inbox_outcome === "executed") {
      const [sourceMetrics, dlqMetrics] = await Promise.all([
        request(fetchImpl, token, `/accounts/${NONPROD.accountId}/queues/${NONPROD.queueId}/metrics`),
        request(fetchImpl, token, `/accounts/${NONPROD.accountId}/queues/${resources.dlqId}/metrics`)
      ]);
      const sourceAfter = count(sourceMetrics, "Source Queue");
      const dlqAfter = count(dlqMetrics, "DLQ");
      assert(sourceAfter === 0, "Source Queue did not return to zero backlog.");
      assert(dlqAfter === resources.dlqBacklogBefore,
        "DLQ backlog changed during the recovery smoke; preserve evidence.");
      return {
        candidateTaskId: row.candidate_id,
        candidateStatus: row.candidate_status,
        recoveryState: row.recovery_state,
        leaseGeneration: row.lease_generation,
        leaseCleared: row.lease_token === null && row.lease_expires_at === null,
        nextAttemptAt: row.next_attempt_at,
        auditEventId: row.audit_event_id,
        auditDecision: row.audit_decision,
        auditReason: row.reason_code,
        triggerTaskId: row.trigger_id,
        triggerStatus: row.trigger_status,
        triggerAttempts: row.trigger_attempts,
        triggerInboxState: row.trigger_inbox_state,
        triggerInboxOutcome: row.trigger_inbox_outcome,
        triggerOutboxState: row.trigger_outbox_state,
        sourceBacklogAfter: sourceAfter,
        dlqBacklogBefore: resources.dlqBacklogBefore,
        dlqBacklogAfter: dlqAfter
      };
    }
    if (row && (row.candidate_status === "failed" || row.recovery_state === "awaiting_reconciliation")) {
      throw new Error("Recovery classified the synthetic task as unsafe; preserve evidence and do not retry.");
    }
    if (index + 1 < maxPolls) await sleepImpl(POLL_INTERVAL_MS);
  }
  throw new Error("Expected expired-lease recovery evidence was not observed; do not rerun or republish.");
}
export async function runNonprodExpiredLeaseRecoverySmoke({
  token, confirmation, runId, fetchImpl = fetch,
  clock = () => new Date().toISOString(),
  randomBytesImpl = randomBytes,
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) {
  validateInputs({ token, confirmation, runId });
  assert(typeof fetchImpl === "function" && typeof clock === "function",
    "Trusted fetch and clock functions are required.");
  const now = new Date(clock()).toISOString();
  const resources = await verifyResources(fetchImpl, token);
  await verifySchema(fetchImpl, token);
  const leaseToken = randomBytesImpl(24).toString("hex");
  assert(/^[a-f0-9]{48}$/.test(leaseToken), "Secure synthetic lease token generation failed.");
  const task = await createSyntheticTasks(fetchImpl, token, runId, now, leaseToken);
  await publishTrigger(fetchImpl, token, task, now);
  const verification = await inspectFinal(fetchImpl, token, resources, task, { sleepImpl });
  return Object.freeze({
    status: "nonprod_expired_lease_recovered_and_audited",
    simulation: "controlled_expired_lease_residue_after_interruption",
    resources: { database: resources.database, queue: resources.queue, consumerWorker: NONPROD.consumerWorker },
    runId,
    ...verification,
    safety: {
      productionTouched: false,
      paidProviderCalls: false,
      aiGeneration: false,
      publishing: false,
      candidateTaskExecuted: false,
      triggerTaskType: TASK_TYPE,
      triggerTaskIsReadOnlyObserver: true,
      queueMessagesPublished: 1,
      originalDlqMessagesModified: false
    }
  });
}
async function main() {
  try {
    const result = await runNonprodExpiredLeaseRecoverySmoke({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      confirmation: process.env.RECOVERY_SMOKE_CONFIRMATION,
      runId: process.env.GITHUB_RUN_ID
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Nonprod recovery smoke failed.");
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
