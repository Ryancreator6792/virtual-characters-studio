function timestamp(value, field) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(field + " must be a valid timestamp.");
  return date.toISOString();
}

const MIN_OUTBOX_LEASE_MS = 1000;
const MAX_OUTBOX_LEASE_MS = 300000;

function positiveInteger(value, field, max) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(field + " is invalid.");
  }
  return value;
}

function createLeaseToken(cryptoProvider) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A secure random source is required for outbox leases.");
  }
  const bytes = new Uint8Array(24);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Every outbox row must have matching event provenance. Child fan-out events
 * additionally remain ineligible until their exact correlated parent completes.
 * Malformed, missing, or mismatched identities fail closed.
 */
function parentCompletionEligibilitySql(outboxAlias) {
  return `(
    EXISTS (
      SELECT 1 FROM agent_task_events AS root_event
      WHERE root_event.event_id = ${outboxAlias}.event_id
        AND root_event.task_id = ${outboxAlias}.task_id
        AND root_event.event_type <> 'child_task_queued'
    )
    OR EXISTS (
      SELECT 1
      FROM agent_task_events AS child_event
      INNER JOIN agent_tasks AS parent
        ON parent.id = CAST(child_event.correlation_id AS INTEGER)
      WHERE child_event.event_id = ${outboxAlias}.event_id
        AND child_event.event_type = 'child_task_queued'
        AND child_event.task_id = ${outboxAlias}.task_id
        AND child_event.correlation_id IS NOT NULL
        AND child_event.correlation_id <> ''
        AND child_event.correlation_id NOT GLOB '*[^0-9]*'
        AND CAST(parent.id AS TEXT) = child_event.correlation_id
        AND CASE WHEN json_valid(child_event.details_json)
          THEN json_extract(child_event.details_json, '$.parentTaskId') END = parent.id
        AND parent.status = 'completed'
    )
  )`;
}

async function createDeadLetterEventId(eventId, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A cryptographic digest source is required for dead-letter audit identity.");
  }
  const input = new TextEncoder().encode("vcs-agent-task-outbox-dead-letter-v1:" + eventId);
  const digest = await cryptoProvider.subtle.digest("SHA-256", input);
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return "outbox_dlq_v1_" + hex;
}

function deadLetterAuditInsert(db, { eventId, auditEventId, attemptCount, now, eligibilitySql, eligibilityValues }) {
  const detailsJson = JSON.stringify({
    outboxEventId: eventId,
    attemptCount,
    reason: "max_attempts_exhausted"
  });
  return db.prepare(
    "INSERT INTO agent_task_events " +
    "(event_id, task_id, event_type, correlation_id, details_json, created_at) " +
    "SELECT ?, task_id, 'outbox_dead_lettered', ?, ?, ? FROM agent_task_outbox " +
    "WHERE event_id = ? AND " + eligibilitySql
  ).bind(auditEventId, eventId, detailsJson, now, eventId, ...eligibilityValues);
}

function deadLetterOutboxUpdate(db, { eventId, now, eligibilitySql, eligibilityValues }) {
  return db.prepare(
    "UPDATE agent_task_outbox SET delivery_state = 'dead_letter', " +
    "lease_token = NULL, lease_expires_at = NULL " +
    "WHERE event_id = ? AND " + eligibilitySql
  ).bind(eventId, ...eligibilityValues);
}

function deadLetterDispatchTaskUpdate(db, { eventId, now }) {
  return db.prepare(
    "UPDATE agent_tasks SET status = 'failed', " +
    "error_message = 'Dispatch outbox exhausted maximum delivery attempts.', " +
    "completed_at = ?, recovery_state = 'dead_letter', next_attempt_at = NULL, " +
    "lease_token = NULL, lease_expires_at = NULL, heartbeat_at = NULL " +
    "WHERE id = (SELECT task_id FROM agent_task_outbox " +
    "WHERE event_id = ? AND event_type = 'agent_task_dispatch' AND delivery_state = 'dead_letter') " +
    "AND status = 'queued' AND recovery_state IN ('ready', 'retry_wait')"
  ).bind(now, eventId);
}

async function deadLetterExhaustedOutbox({ db, now, maxAttempts, cryptoProvider, limit = 10 }) {
  let processed = 0;
  for (let index = 0; index < limit; index += 1) {
    const candidate = await db.prepare(
      "SELECT outbox.event_id, outbox.attempt_count FROM agent_task_outbox AS outbox " +
      "WHERE outbox.attempt_count >= ? AND (" +
      "outbox.delivery_state = 'pending' OR " +
      "(outbox.delivery_state = 'delivering' AND outbox.lease_expires_at IS NOT NULL AND outbox.lease_expires_at <= ?)" +
      ") AND " + parentCompletionEligibilitySql("outbox") +
      " ORDER BY outbox.available_at, outbox.created_at, outbox.event_id LIMIT 1"
    ).bind(maxAttempts, now).first();

    if (!candidate) break;

    if (typeof db.batch !== "function") {
      throw new Error("A D1 database with atomic batch support is required for outbox dead-letter transitions.");
    }
    const auditEventId = await createDeadLetterEventId(candidate.event_id, cryptoProvider);
    const eligibilitySql =
      "attempt_count >= ? AND (delivery_state = 'pending' OR " +
      "(delivery_state = 'delivering' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)) " +
      "AND " + parentCompletionEligibilitySql("agent_task_outbox");
    const eligibilityValues = [maxAttempts, now];
    const results = await db.batch([
      deadLetterAuditInsert(db, {
        eventId: candidate.event_id,
        auditEventId,
        attemptCount: candidate.attempt_count,
        now,
        eligibilitySql,
        eligibilityValues
      }),
      deadLetterOutboxUpdate(db, {
        eventId: candidate.event_id,
        now,
        eligibilitySql,
        eligibilityValues
      }),
      deadLetterDispatchTaskUpdate(db, { eventId: candidate.event_id, now })
    ]);

    const changed = Number(results?.[1]?.meta?.changes || 0);
    if (changed !== 1) break;
    processed += 1;
  }
  return processed;
}

async function deadLetterClaimedOutbox({
  db, eventId, leaseToken, now, maxAttempts, attemptCount, cryptoProvider
}) {
  if (typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required for outbox dead-letter transitions.");
  }
  const auditEventId = await createDeadLetterEventId(eventId, cryptoProvider);
  const eligibilitySql =
    "delivery_state = 'delivering' AND lease_token = ? AND lease_expires_at > ? AND attempt_count >= ? " +
    "AND " + parentCompletionEligibilitySql("agent_task_outbox");
  const eligibilityValues = [leaseToken, now, maxAttempts];
  const results = await db.batch([
    deadLetterAuditInsert(db, {
      eventId,
      auditEventId,
      attemptCount,
      now,
      eligibilitySql,
      eligibilityValues
    }),
    deadLetterOutboxUpdate(db, {
      eventId,
      now,
      eligibilitySql,
      eligibilityValues
    }),
    deadLetterDispatchTaskUpdate(db, { eventId, now })
  ]);
  return Number(results?.[1]?.meta?.changes || 0) === 1;
}

/**
 * Bounded, read-only inventory of terminal outbox deliveries.
 * Payloads, dedupe keys, lease credentials, and provider data are never selected.
 */
export async function getDeadLetterAgentTaskOutboxReport({
  db, limit = 20, now = Date.now()
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const safeLimit = positiveInteger(limit, "limit", 50);
  const observedAt = timestamp(now, "now");
  let result;
  try {
    result = await db.prepare(
      "SELECT outbox.event_id, outbox.task_id, outbox.event_type, " +
      "outbox.attempt_count, outbox.available_at, outbox.created_at, " +
      "task.agent_role, task.task_type, task.status, task.recovery_state " +
      "FROM agent_task_outbox AS outbox " +
      "INNER JOIN agent_tasks AS task ON task.id = outbox.task_id " +
      "WHERE outbox.delivery_state = 'dead_letter' " +
      "ORDER BY outbox.created_at DESC, outbox.event_id ASC LIMIT ?"
    ).bind(safeLimit).all();
  } catch {
    throw new Error("Dead-letter outbox inventory query failed.");
  }
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid dead-letter outbox inventory result.");
  }
  const items = result.results.map(row => ({
    eventId: typeof row.event_id === "string" ? row.event_id : null,
    taskId: Number.isSafeInteger(Number(row.task_id)) ? Number(row.task_id) : null,
    eventType: typeof row.event_type === "string" ? row.event_type : null,
    attemptCount: Number.isSafeInteger(Number(row.attempt_count)) && Number(row.attempt_count) >= 0
      ? Number(row.attempt_count) : 0,
    availableAt: typeof row.available_at === "string" ? row.available_at : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : null,
    task: {
      agentRole: typeof row.agent_role === "string" ? row.agent_role : null,
      taskType: typeof row.task_type === "string" ? row.task_type : null,
      status: typeof row.status === "string" ? row.status : null,
      recoveryState: typeof row.recovery_state === "string" ? row.recovery_state : null
    }
  })).filter(item => item.eventId && item.taskId !== null && item.eventType);
  return {
    observedAt,
    source: "agent_task_outbox + agent_tasks",
    limit: safeLimit,
    returnedItems: items.length,
    items,
    safety: {
      readOnly: true,
      databaseWrites: false,
      queuePublication: false,
      taskExecution: false,
      providerCalls: false,
      sensitivePayloadsOmitted: true
    }
  };
}

/**
 * Claims one due outbox row. Network delivery is deliberately outside this store.
 * The returned dedupeKey must be forwarded to the receiving system as its
 * idempotency key because delivery is at-least-once, not exactly-once.
 */
export async function claimNextAgentTaskOutbox({
  db, now = Date.now(), leaseMs = 30_000, maxAttempts = 8,
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const nowIso = timestamp(now, "now");
  if (!Number.isSafeInteger(leaseMs) || leaseMs < MIN_OUTBOX_LEASE_MS || leaseMs > MAX_OUTBOX_LEASE_MS) {
    throw new Error("leaseMs must be between 1000 and 300000.");
  }
  const leaseDuration = leaseMs;
  const attemptsLimit = positiveInteger(maxAttempts, "maxAttempts", 100);
  const leaseToken = createLeaseToken(cryptoProvider);
  const leaseExpiresAt = new Date(Date.parse(nowIso) + leaseDuration).toISOString();

  // Exhausted rows are retired in a single atomic audit+state transition.
  // Bound cleanup work so a large backlog cannot monopolize one dispatch pass.
  await deadLetterExhaustedOutbox({
    db,
    now: nowIso,
    maxAttempts: attemptsLimit,
    cryptoProvider
  });

  const row = await db.prepare(
    "UPDATE agent_task_outbox SET delivery_state = 'delivering', " +
    "lease_token = ?, lease_expires_at = ?, attempt_count = attempt_count + 1 " +
    "WHERE event_id = (" +
    "SELECT candidate.event_id FROM agent_task_outbox AS candidate " +
    "WHERE candidate.attempt_count < ? AND candidate.available_at <= ? AND (" +
    "candidate.delivery_state = 'pending' OR " +
    "(candidate.delivery_state = 'delivering' AND candidate.lease_expires_at IS NOT NULL AND candidate.lease_expires_at <= ?)) " +
    "AND " + parentCompletionEligibilitySql("candidate") +
    " ORDER BY candidate.available_at, candidate.created_at, candidate.event_id LIMIT 1" +
    ") AND agent_task_outbox.attempt_count < ? AND agent_task_outbox.available_at <= ? AND (" +
    "agent_task_outbox.delivery_state = 'pending' OR " +
    "(agent_task_outbox.delivery_state = 'delivering' AND agent_task_outbox.lease_expires_at IS NOT NULL AND agent_task_outbox.lease_expires_at <= ?)" +
    ") AND " + parentCompletionEligibilitySql("agent_task_outbox") +
    " RETURNING event_id, task_id, dedupe_key, event_type, payload_json, attempt_count, lease_token, lease_expires_at"
  ).bind(leaseToken, leaseExpiresAt, attemptsLimit, nowIso, nowIso, attemptsLimit, nowIso, nowIso).first();

  return row ? { ...row } : null;
}

/** Fenced acknowledgement: stale or expired workers cannot mark an event delivered. */
export async function markAgentTaskOutboxDelivered({
  db, eventId, leaseToken, now = Date.now()
} = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  if (typeof eventId !== "string" || !eventId.trim() || eventId.length > 128) {
    throw new Error("eventId is invalid.");
  }
  if (typeof leaseToken !== "string" || leaseToken.length !== 48) {
    throw new Error("leaseToken is invalid.");
  }
  const nowIso = timestamp(now, "now");
  const result = await db.prepare(
    "UPDATE agent_task_outbox SET delivery_state = 'delivered', delivered_at = ?, " +
    "lease_token = NULL, lease_expires_at = NULL " +
    "WHERE event_id = ? AND delivery_state = 'delivering' AND lease_token = ? " +
    "AND lease_expires_at > ?"
  ).bind(nowIso, eventId, leaseToken, nowIso).run();
  return Number(result && result.meta && result.meta.changes || 0) === 1;
}

/**
 * Releases a failed delivery for retry, or atomically records and dead-letters
 * it after maxAttempts. retryAt is chosen by the caller's bounded backoff policy.
 */
export async function releaseAgentTaskOutboxForRetry({
  db, eventId, leaseToken, now = Date.now(), retryAt, maxAttempts = 8,
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  if (typeof eventId !== "string" || !eventId.trim() || eventId.length > 128) {
    throw new Error("eventId is invalid.");
  }
  if (typeof leaseToken !== "string" || leaseToken.length !== 48) {
    throw new Error("leaseToken is invalid.");
  }
  const nowIso = timestamp(now, "now");
  const availableAt = timestamp(retryAt, "retryAt");
  const attemptsLimit = positiveInteger(maxAttempts, "maxAttempts", 100);

  // The terminal attempt uses the same atomic audit+state transition as recovery
  // cleanup. The live lease fence prevents a stale worker from recording it.
  const terminal = await db.prepare(
    "SELECT attempt_count FROM agent_task_outbox WHERE event_id = ? " +
    "AND delivery_state = 'delivering' AND lease_token = ? " +
    "AND lease_expires_at > ? AND attempt_count >= ?"
  ).bind(eventId, leaseToken, nowIso, attemptsLimit).first();

  if (terminal) {
    return deadLetterClaimedOutbox({
      db, eventId, leaseToken, now: nowIso, maxAttempts: attemptsLimit, attemptCount: terminal.attempt_count, cryptoProvider
    });
  }

  const result = await db.prepare(
    "UPDATE agent_task_outbox SET delivery_state = 'pending', available_at = ?, " +
    "lease_token = NULL, lease_expires_at = NULL " +
    "WHERE event_id = ? AND delivery_state = 'delivering' AND lease_token = ? " +
    "AND lease_expires_at > ? AND attempt_count < ?"
  ).bind(availableAt, eventId, leaseToken, nowIso, attemptsLimit).run();
  return Number(result && result.meta && result.meta.changes || 0) === 1;
}
