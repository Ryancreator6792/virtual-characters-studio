import assert from "node:assert/strict";

const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
const SOURCE_QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const SOURCE_QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const DLQ_NAME = "vcs-agent-task-dispatch-nonprod-dlq";
const API_BASE = "https://api.cloudflare.com/client/v4";

function normalizeRunId(value) {
  const runId = String(value ?? "").trim();
  assert.match(runId, /^[1-9][0-9]{0,19}$/, "A valid numeric GitHub Actions run ID is required.");
  return runId;
}

async function request(fetchImpl, token, path, options = {}) {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    ...options,
    redirect: "error",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
  });
  const payload = await response.json();
  assert.equal(response.ok && payload?.success === true, true,
    `Cloudflare read failed (HTTP ${response.status}).`);
  return payload.result;
}

async function query(fetchImpl, token, sql, params = []) {
  const result = await request(fetchImpl, token,
    `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    { method: "POST", body: JSON.stringify({ sql, params }) });
  assert.equal(Array.isArray(result) && result.length === 1 && result[0]?.success === true, true,
    "D1 read response was incomplete.");
  return result[0].results || [];
}

function backlog(metrics) {
  const value = Number(metrics?.backlog_count);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export async function inspectPreviousDuplicateDelivery({
  token, targetRunId, fetchImpl = fetch
} = {}) {
  assert.equal(typeof token === "string" && token.length > 0, true,
    "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required.");
  const runId = normalizeRunId(targetRunId);
  const eventId = `evt_vcs_duplicate_${runId}`;
  const idempotencyKey = `vcs-agent-queue-duplicate-delivery:${runId}`;

  const [database, queues, sourceQueue, sourceMetrics, rows, inboxColumns, migrationTable, effectSchema] = await Promise.all([
    request(fetchImpl, token, `/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}`),
    request(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues?page=1&per_page=100`),
    request(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${SOURCE_QUEUE_ID}`),
    request(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${SOURCE_QUEUE_ID}/metrics`),
    query(fetchImpl, token, `
      SELECT t.id AS task_id, t.agent_role, t.task_type, t.status AS task_status,
        t.attempts, t.recovery_state, t.error_message,
        e.event_id, e.event_type,
        o.dedupe_key, o.payload_json, o.delivery_state, o.attempt_count AS outbox_attempt_count,
        i.event_id AS inbox_event_id, i.state AS inbox_state, i.outcome
      FROM agent_tasks t
      LEFT JOIN agent_task_events e ON e.task_id = t.id AND e.event_id = ?
      LEFT JOIN agent_task_outbox o ON o.task_id = t.id AND o.event_id = ?
      LEFT JOIN agent_task_queue_inbox i ON i.task_id = t.id AND i.event_id = ?
      WHERE t.idempotency_scope = 'nonprod-duplicate-delivery-smoke-v1'
        AND t.idempotency_key = ? LIMIT 2
    `, [eventId, eventId, eventId, idempotencyKey]),
    query(fetchImpl, token, "PRAGMA table_info(agent_task_queue_inbox)"),
    query(fetchImpl, token, "SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'd1_migrations'"),
    query(fetchImpl, token, "SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('agent_task_effects', 'agent_task_effect_events') ORDER BY name")
  ]);

  assert.equal(database?.uuid, DATABASE_ID, "D1 identity mismatch.");
  assert.equal(sourceQueue?.queue_id, SOURCE_QUEUE_ID, "Source Queue identity mismatch.");
  assert.equal(sourceQueue?.queue_name, SOURCE_QUEUE_NAME, "Source Queue name mismatch.");
  assert.equal(Array.isArray(queues), true, "Queue inventory response was malformed.");
  const dlqMatches = queues.filter(queue => queue?.queue_name === DLQ_NAME);
  assert.equal(dlqMatches.length, 1, "The configured Nonprod DLQ must resolve exactly once.");
  const dlqId = dlqMatches[0]?.queue_id ?? dlqMatches[0]?.id;
  assert.equal(typeof dlqId === "string" && /^[a-f0-9]{32}$/i.test(dlqId), true,
    "The configured Nonprod DLQ did not expose a valid Queue ID.");

  const [dlqQueue, dlqMetrics] = await Promise.all([
    request(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${dlqId}`),
    request(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues/${dlqId}/metrics`)
  ]);
  assert.equal((dlqQueue?.queue_id ?? dlqQueue?.id), dlqId, "DLQ identity mismatch.");
  assert.equal(dlqQueue?.queue_name, DLQ_NAME, "DLQ name mismatch.");
  assert.equal(rows.length <= 1, true, "Multiple task rows found; preserve evidence.");
  const row = rows[0] || null;
  const migrationLedgerPresent = migrationTable.some(table => table.name === "d1_migrations");
  const appliedMigrations = migrationLedgerPresent
    ? (await query(fetchImpl, token, "SELECT name FROM d1_migrations ORDER BY name")).map(row => row.name)
    : [];
  const requiredMigrationName = "0008_monotonic_queue_inbox_heartbeats.sql";
  const effectJournalMigrationName = "0009_durable_agent_task_effect_journal.sql";
  const effectTableNames = new Set(effectSchema.map(table => table.name));
  const effectJournalTablesPresent = effectTableNames.has("agent_task_effects") &&
    effectTableNames.has("agent_task_effect_events");
  const inboxColumnNames = new Set(inboxColumns.map(column => column.name));
  const inboxHeartbeatAtColumnPresent = inboxColumnNames.has("heartbeat_at");
  let payloadSummary = null;
  if (row?.payload_json) {
    try {
      const parsed = JSON.parse(row.payload_json);
      payloadSummary = {
        validJson: true,
        keys: Object.keys(parsed).sort(),
        hasConsumerPayloadIdentity: parsed.version === 1 &&
          Number(parsed.taskId) === Number(row.task_id) && parsed.eventId === eventId
      };
    } catch {
      payloadSummary = { validJson: false };
    }
  }

  const effectRows = row && effectJournalTablesPresent
    ? await query(fetchImpl, token, `
        SELECT id AS effect_id, operation_key, operation_type, state,
          provider, provider_operation_id, attempt_generation,
          last_lease_generation, error_class, created_at, updated_at, resolved_at
        FROM agent_task_effects WHERE task_id = ? ORDER BY id LIMIT 25
      `, [row.task_id])
    : [];

  return {
    targetRunId: runId,
    resources: { database: database.name, sourceQueue: sourceQueue.queue_name, deadLetterQueue: dlqQueue.queue_name },
    queueDepth: {
      sourceBacklogCount: backlog(sourceMetrics),
      deadLetterBacklogCount: backlog(dlqMetrics),
      dlqMetricsAvailable: backlog(dlqMetrics) !== null
    },
    schemaReadiness: {
      inboxHeartbeatAtColumnPresent,
      requiredMigration: requiredMigrationName,
      ready: inboxHeartbeatAtColumnPresent &&
        appliedMigrations.includes(effectJournalMigrationName) && effectJournalTablesPresent,
      migrationLedgerPresent,
      appliedMigrations,
      requiredMigrationRecorded: appliedMigrations.includes(requiredMigrationName),
      effectJournalMigration: effectJournalMigrationName,
      effectJournalMigrationRecorded: appliedMigrations.includes(effectJournalMigrationName),
      effectJournalTablesPresent
    },
    taskFound: Boolean(row),
    durableState: row ? {
      taskId: row.task_id, role: row.agent_role, taskType: row.task_type,
      taskStatus: row.task_status, attempts: row.attempts, recoveryState: row.recovery_state,
      errorMessage: row.error_message ?? null,
      effectJournal: effectRows.map(effect => ({
        effectId: effect.effect_id, operationKey: effect.operation_key,
        operationType: effect.operation_type, state: effect.state,
        provider: effect.provider, providerOperationIdPresent: Boolean(effect.provider_operation_id),
        attemptGeneration: effect.attempt_generation,
        lastLeaseGeneration: effect.last_lease_generation,
        errorClass: effect.error_class, createdAt: effect.created_at,
        updatedAt: effect.updated_at, resolvedAt: effect.resolved_at
      })),
      eventId: row.event_id, eventType: row.event_type,
      outboxDedupeKey: row.dedupe_key, outboxState: row.delivery_state,
      outboxAttemptCount: row.outbox_attempt_count,
      inboxEventId: row.inbox_event_id, inboxState: row.inbox_state, inboxOutcome: row.outcome,
      payload: payloadSummary
    } : null,
    safety: {
      readOnly: true,
      d1Statements: "SELECT and PRAGMA read-only",
      queueOperations: "GET only",
      noMessagesPublished: true,
      noRowsModified: true
    }
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const result = await inspectPreviousDuplicateDelivery({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      targetRunId: process.env.TARGET_RUN_ID
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Evidence inspection failed.");
    process.exitCode = 1;
  }
}
