function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("A valid D1 database is required.");
}
function requiredText(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value || value.length > max) {
    throw new Error(field + " is invalid.");
  }
  return value;
}
function validTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function createInboxLeaseToken(cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required.");
  }
  const bytes = new Uint8Array(24);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function reserveAgentTaskQueueInbox({
  db, eventId, taskId, idempotencyKey, now = new Date().toISOString(),
  leaseMs = 60000, tokenFactory = createInboxLeaseToken
} = {}) {
  validateDatabase(db);
  const safeEventId = requiredText(eventId, "eventId", 128);
  const safeKey = requiredText(idempotencyKey, "idempotencyKey", 256);
  if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error("taskId must be a positive integer.");
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 900000) throw new Error("leaseMs is invalid.");
  const nowIso = validTime(now);
  const expiresAt = new Date(Date.parse(nowIso) + leaseMs).toISOString();
  const token = requiredText(tokenFactory(), "lease token", 128);
  if (token.length < 32) throw new Error("lease token is too short.");

  await db.prepare(`
    INSERT OR IGNORE INTO agent_task_queue_inbox
      (event_id, task_id, idempotency_key, state, lease_token, lease_expires_at, attempt_count, received_at)
    VALUES (?, ?, ?, 'processing', ?, ?, 1, ?)
  `).bind(safeEventId, taskId, safeKey, token, expiresAt, nowIso).run();

  const row = await db.prepare(`
    SELECT event_id, task_id, idempotency_key, state, lease_token, lease_expires_at
    FROM agent_task_queue_inbox WHERE event_id = ? OR idempotency_key = ? LIMIT 1
  `).bind(safeEventId, safeKey).first();
  if (!row) throw new Error("Inbox reservation could not be read.");
  if (row.event_id !== safeEventId || row.task_id !== taskId || row.idempotency_key !== safeKey) {
    return { reserved: false, reason: "inbox_identity_conflict" };
  }
  if (row.state === "processed") return { reserved: false, processed: true };
  if (row.lease_token === token) return { reserved: true, leaseToken: token };

  const reclaimed = await db.prepare(`
    UPDATE agent_task_queue_inbox
    SET lease_token = ?, lease_expires_at = ?, attempt_count = attempt_count + 1
    WHERE event_id = ? AND task_id = ? AND idempotency_key = ?
      AND state = 'processing' AND lease_expires_at <= ?
  `).bind(token, expiresAt, safeEventId, taskId, safeKey, nowIso).run();
  if (Number(reclaimed?.meta?.changes ?? 0) === 1) return { reserved: true, leaseToken: token };
  return { reserved: false, reason: "inbox_busy" };
}

export async function completeAgentTaskQueueInbox({
  db, eventId, taskId, idempotencyKey, leaseToken, outcome,
  now = new Date().toISOString()
} = {}) {
  validateDatabase(db);
  const safeEventId = requiredText(eventId, "eventId", 128);
  const safeKey = requiredText(idempotencyKey, "idempotencyKey", 256);
  const safeToken = requiredText(leaseToken, "leaseToken", 128);
  const safeOutcome = requiredText(outcome, "outcome", 80);
  if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error("taskId must be a positive integer.");
  const nowIso = validTime(now);
  const result = await db.prepare(`
    UPDATE agent_task_queue_inbox
    SET state = 'processed', outcome = ?, processed_at = ?,
      lease_token = NULL, lease_expires_at = NULL
    WHERE event_id = ? AND task_id = ? AND idempotency_key = ?
      AND state = 'processing' AND lease_token = ? AND lease_expires_at > ?
  `).bind(safeOutcome, nowIso, safeEventId, taskId, safeKey, safeToken, nowIso).run();
  return Number(result?.meta?.changes ?? 0) === 1;
}
