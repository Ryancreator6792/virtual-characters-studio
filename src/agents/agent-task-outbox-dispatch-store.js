function timestamp(value, field) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(field + " must be a valid timestamp.");
  return date.toISOString();
}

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
  const leaseDuration = positiveInteger(leaseMs, "leaseMs", 300_000);
  const attemptsLimit = positiveInteger(maxAttempts, "maxAttempts", 100);
  const leaseToken = createLeaseToken(cryptoProvider);
  const leaseExpiresAt = new Date(Date.parse(nowIso) + leaseDuration).toISOString();

  // A worker that repeatedly crashes after claiming must not bypass the retry cap.
  // Retire exhausted pending/expired rows before selecting another delivery.
  await db.prepare(
    "UPDATE agent_task_outbox SET delivery_state = 'dead_letter', " +
    "lease_token = NULL, lease_expires_at = NULL " +
    "WHERE attempt_count >= ? AND (" +
    "delivery_state = 'pending' OR " +
    "(delivery_state = 'delivering' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)" +
    ")"
  ).bind(attemptsLimit, nowIso).run();

  const row = await db.prepare(
    "UPDATE agent_task_outbox SET delivery_state = 'delivering', " +
    "lease_token = ?, lease_expires_at = ?, attempt_count = attempt_count + 1 " +
    "WHERE event_id = (" +
    "SELECT event_id FROM agent_task_outbox " +
    "WHERE attempt_count < ? AND available_at <= ? AND (" +
    "delivery_state = 'pending' OR " +
    "(delivery_state = 'delivering' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)) " +
    "ORDER BY available_at, created_at, event_id LIMIT 1" +
    ") AND attempt_count < ? AND available_at <= ? AND (" +
    "delivery_state = 'pending' OR " +
    "(delivery_state = 'delivering' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)" +
    ") RETURNING event_id, task_id, dedupe_key, event_type, payload_json, attempt_count, lease_token, lease_expires_at"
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
 * Releases a failed delivery for retry, or dead-letters it after maxAttempts.
 * retryAt is chosen by the caller's bounded backoff policy.
 */
export async function releaseAgentTaskOutboxForRetry({
  db, eventId, leaseToken, now = Date.now(), retryAt, maxAttempts = 8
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
  const result = await db.prepare(
    "UPDATE agent_task_outbox SET " +
    "delivery_state = CASE WHEN attempt_count >= ? THEN 'dead_letter' ELSE 'pending' END, " +
    "available_at = CASE WHEN attempt_count >= ? THEN available_at ELSE ? END, " +
    "lease_token = NULL, lease_expires_at = NULL " +
    "WHERE event_id = ? AND delivery_state = 'delivering' AND lease_token = ? " +
    "AND lease_expires_at > ?"
  ).bind(attemptsLimit, attemptsLimit, availableAt, eventId, leaseToken, nowIso).run();
  return Number(result && result.meta && result.meta.changes || 0) === 1;
}
