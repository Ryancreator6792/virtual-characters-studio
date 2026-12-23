const MIN_LEASE_DURATION_MS = 1000;
const MAX_LEASE_DURATION_MS = 15 * 60 * 1000;

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }
}

function positiveTaskId(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error("taskId must be a positive integer.");
  }
  return value;
}

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new Error(field + " is invalid.");
  }
  return value.trim();
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("now must be a valid timestamp.");
  }
  return date.toISOString();
}

function validateDuration(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < MIN_LEASE_DURATION_MS ||
    value > MAX_LEASE_DURATION_MS
  ) {
    throw new Error("leaseDurationMs must be between 1000 and 900000.");
  }
  return value;
}

function createSecureToken(cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required.");
  }
  const bytes = new Uint8Array(32);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function createEventId(cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required.");
  }
  const bytes = new Uint8Array(16);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Internal storage primitive only.
 *
 * The caller MUST authenticate the human owner and authorize the dedicated
 * reconciliation operation before invoking this function. actorId is audit
 * attribution, not an authentication credential. This module is intentionally
 * not wired to an HTTP route, Owner Companion capability, agent executor,
 * Queue, Cron, recovery coordinator, or Worker entrypoint.
 *
 * Claiming does not modify task execution state. A single D1 batch conditionally
 * acquires the per-task lease and appends its audit record. An audit invariant
 * failure aborts the batch so a lease cannot be committed without its audit.
 */
export async function claimAgentTaskReconciliationLease({
  db,
  taskId,
  actorId,
  now = Date.now(),
  leaseDurationMs = 60000,
  tokenFactory = createSecureToken,
  eventIdFactory = createEventId
} = {}) {
  validateDatabase(db);
  const id = positiveTaskId(taskId);
  const actor = requiredText(actorId, "actorId");
  const nowIso = normalizeNow(now);
  const duration = validateDuration(leaseDurationMs);
  const expiresAt = new Date(Date.parse(nowIso) + duration).toISOString();

  if (typeof tokenFactory !== "function" || typeof eventIdFactory !== "function") {
    throw new Error("Trusted token and event ID factories are required.");
  }
  const token = requiredText(tokenFactory(), "generated lease token", 64);
  if (!/^[0-9a-f]{64}$/.test(token)) {
    throw new Error("Generated lease token must be 32 bytes of lowercase hexadecimal.");
  }
  const eventId = requiredText(eventIdFactory(), "generated event ID", 32);
  if (!/^[0-9a-f]{32}$/.test(eventId)) {
    throw new Error("Generated event ID must be 16 bytes of lowercase hexadecimal.");
  }

  const claim = db.prepare(`
    INSERT INTO agent_task_reconciliation_leases (
      task_id, actor_id, lease_token, generation, expires_at, created_at, updated_at
    )
    SELECT ?, ?, ?, 1, ?, ?, ?
    FROM agent_tasks AS task
    WHERE task.id = ?
      AND task.status = 'failed'
      AND task.recovery_state = 'awaiting_reconciliation'
      AND EXISTS (
        SELECT 1
        FROM agent_task_effects AS effect
        WHERE effect.task_id = task.id
          AND effect.state = 'unknown'
      )
    ON CONFLICT(task_id) DO UPDATE SET
      actor_id = excluded.actor_id,
      lease_token = excluded.lease_token,
      generation = agent_task_reconciliation_leases.generation + 1,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
    WHERE agent_task_reconciliation_leases.lease_token IS NULL
       OR agent_task_reconciliation_leases.expires_at <= ?
  `).bind(id, actor, token, expiresAt, nowIso, nowIso, id, nowIso);

  const audit = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit (
      event_id, task_id, actor_id, event_type, generation, expires_at, observed_at
    )
    SELECT ?, task_id, actor_id, 'lease_claimed', generation, expires_at, ?
    FROM agent_task_reconciliation_leases
    WHERE task_id = ?
      AND actor_id = ?
      AND lease_token = ?
      AND expires_at = ?
  `).bind(eventId, nowIso, id, actor, token, expiresAt);

  // If the claim row exists but its audit row was not inserted, deliberately
  // violate NOT NULL inside the same D1 batch to force rollback. A failed claim
  // has no matching token and therefore does not trigger this guard.
  const auditGuard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit (
      event_id, task_id, actor_id, event_type, generation, expires_at, observed_at
    )
    SELECT NULL, task_id, actor_id, 'lease_claimed', generation, expires_at, ?
    FROM agent_task_reconciliation_leases
    WHERE task_id = ?
      AND actor_id = ?
      AND lease_token = ?
      AND expires_at = ?
      AND NOT EXISTS (
        SELECT 1 FROM agent_task_reconciliation_audit WHERE event_id = ?
      )
  `).bind(nowIso, id, actor, token, expiresAt, eventId);

  const results = await db.batch([claim, audit, auditGuard]);
  const claimed = Number(results?.[0]?.meta?.changes ?? 0) === 1;
  const audited = Number(results?.[1]?.meta?.changes ?? 0) === 1;

  if (!claimed) {
    return { claimed: false, reason: "task_not_claimable_or_lease_held" };
  }
  if (!audited) {
    throw new Error("Reconciliation lease audit receipt is inconsistent.");
  }

  const lease = await db.prepare(`
    SELECT generation, expires_at
    FROM agent_task_reconciliation_leases
    WHERE task_id = ? AND actor_id = ? AND lease_token = ?
  `).bind(id, actor, token).first();

  if (
    !lease ||
    !Number.isSafeInteger(lease.generation) ||
    lease.generation < 1 ||
    lease.expires_at !== expiresAt
  ) {
    throw new Error("Claimed reconciliation lease could not be verified.");
  }

  return {
    claimed: true,
    taskId: id,
    actorId: actor,
    lease: {
      token,
      generation: lease.generation,
      expiresAt: lease.expires_at
    },
    audit: {
      eventId,
      recorded: true
    }
  };
}

function lifecycleCredentials(token, generation) {
  const leaseToken = requiredText(token, "lease token", 64);
  if (!/^[0-9a-f]{64}$/.test(leaseToken)) throw new Error("lease token must be 32 bytes of lowercase hexadecimal.");
  if (!Number.isSafeInteger(generation) || generation < 1) throw new Error("generation must be a positive integer.");
  return { token: leaseToken, generation };
}
function lifecycleEventId(factory) {
  if (typeof factory !== "function") throw new Error("Trusted event ID factory is required.");
  const id = requiredText(factory(), "generated event ID", 32);
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error("Generated event ID must be 16 bytes of lowercase hexadecimal.");
  return id;
}

/** Internal primitive. The caller must authenticate and authorize the owner. */
export async function renewAgentTaskReconciliationLease({
  db, taskId, actorId, token, generation, now = Date.now(),
  leaseDurationMs = 60000, eventIdFactory = createEventId
} = {}) {
  validateDatabase(db);
  const id = positiveTaskId(taskId), actor = requiredText(actorId, "actorId");
  const credentials = lifecycleCredentials(token, generation);
  const nowIso = normalizeNow(now), duration = validateDuration(leaseDurationMs);
  const expiresAt = new Date(Date.parse(nowIso) + duration).toISOString();
  const eventId = lifecycleEventId(eventIdFactory);
  const update = db.prepare(`
    UPDATE agent_task_reconciliation_leases SET expires_at = ?, updated_at = ?
    WHERE task_id = ? AND actor_id = ? AND lease_token = ? AND generation = ?
      AND expires_at > ?
      AND EXISTS (SELECT 1 FROM agent_tasks task
        WHERE task.id = agent_task_reconciliation_leases.task_id
          AND task.status = 'failed' AND task.recovery_state = 'awaiting_reconciliation'
          AND EXISTS (SELECT 1 FROM agent_task_effects effect
            WHERE effect.task_id = task.id AND effect.state = 'unknown'))
  `).bind(expiresAt, nowIso, id, actor, credentials.token, credentials.generation, nowIso);
  const audit = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT ?, task_id, actor_id, 'lease_renewed', generation, expires_at, ?
    FROM agent_task_reconciliation_leases
    WHERE task_id = ? AND actor_id = ? AND lease_token = ? AND generation = ? AND expires_at = ?
  `).bind(eventId, nowIso, id, actor, credentials.token, credentials.generation, expiresAt);
  const guard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT NULL, ?, ?, 'lease_renewed', ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM agent_task_reconciliation_leases
      WHERE task_id = ? AND actor_id = ? AND lease_token = ? AND generation = ? AND expires_at = ?)
      AND NOT EXISTS (SELECT 1 FROM agent_task_reconciliation_audit WHERE event_id = ?)
  `).bind(id, actor, credentials.generation, expiresAt, nowIso,
    id, actor, credentials.token, credentials.generation, expiresAt, eventId);
  const results = await db.batch([update, audit, guard]);
  if (Number(results?.[0]?.meta?.changes ?? 0) !== 1) return { renewed: false, reason: "lease_not_current_or_task_not_reconcilable" };
  if (Number(results?.[1]?.meta?.changes ?? 0) !== 1) throw new Error("Reconciliation lease renewal audit receipt is inconsistent.");
  return { renewed: true, taskId: id, actorId: actor,
    lease: { token: credentials.token, generation: credentials.generation, expiresAt },
    audit: { eventId, recorded: true } };
}

/** Internal primitive. Releases only the exact, unexpired owner-held lease. */
export async function releaseAgentTaskReconciliationLease({
  db, taskId, actorId, token, generation, now = Date.now(),
  eventIdFactory = createEventId
} = {}) {
  validateDatabase(db);
  const id = positiveTaskId(taskId), actor = requiredText(actorId, "actorId");
  const credentials = lifecycleCredentials(token, generation);
  const nowIso = normalizeNow(now), eventId = lifecycleEventId(eventIdFactory);
  const audit = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT ?, task_id, actor_id, 'lease_released', generation, expires_at, ?
    FROM agent_task_reconciliation_leases
    WHERE task_id = ? AND actor_id = ? AND lease_token = ? AND generation = ? AND expires_at > ?
  `).bind(eventId, nowIso, id, actor, credentials.token, credentials.generation, nowIso);
  const release = db.prepare(`
    UPDATE agent_task_reconciliation_leases
    SET actor_id = NULL, lease_token = NULL, expires_at = NULL, updated_at = ?
    WHERE task_id = ? AND actor_id = ? AND lease_token = ? AND generation = ? AND expires_at > ?
  `).bind(nowIso, id, actor, credentials.token, credentials.generation, nowIso);
  // After release, verify that the audit receipt exists. If an insert is
  // silently suppressed (for example by a trigger), deliberately violate the
  // NOT NULL event_id constraint so the batch rolls the lease release back.
  const guard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT NULL, ?, ?, 'lease_released', ?, ?, ?
    FROM agent_task_reconciliation_leases
    WHERE task_id = ? AND generation = ?
      AND actor_id IS NULL AND lease_token IS NULL AND expires_at IS NULL
      AND updated_at = ?
      AND NOT EXISTS (SELECT 1 FROM agent_task_reconciliation_audit WHERE event_id = ?)
  `).bind(id, actor, credentials.generation, nowIso, nowIso,
    id, credentials.generation, nowIso, eventId);
  const results = await db.batch([audit, release, guard]);
  if (Number(results?.[0]?.meta?.changes ?? 0) !== 1 || Number(results?.[1]?.meta?.changes ?? 0) !== 1) {
    return { released: false, reason: "lease_not_current_or_already_expired" };
  }
  return { released: true, taskId: id, actorId: actor, generation: credentials.generation,
    audit: { eventId, recorded: true } };
}


/**
 * Read-only validation for a currently held reconciliation lease.
 * This is not an authentication boundary: callers must authenticate the owner
 * and authorize the operation before using the result to gate any action.
 */
export async function validateAgentTaskReconciliationLease({
  db, taskId, actorId, token, generation, now = Date.now()
} = {}) {
  validateDatabase(db);
  const id = positiveTaskId(taskId);
  const actor = requiredText(actorId, "actorId");
  const credentials = lifecycleCredentials(token, generation);
  const nowIso = normalizeNow(now);
  const row = await db.prepare(`
    SELECT lease.task_id, lease.actor_id, lease.lease_token,
           lease.generation, lease.expires_at,
           task.status AS task_status,
           task.recovery_state AS recovery_state,
           EXISTS (
             SELECT 1 FROM agent_task_effects AS effect
             WHERE effect.task_id = task.id AND effect.state = 'unknown'
           ) AS has_unknown_effect
    FROM agent_task_reconciliation_leases AS lease
    JOIN agent_tasks AS task ON task.id = lease.task_id
    WHERE lease.task_id = ?
  `).bind(id).first();

  if (!row) return { valid: false, reason: "lease_not_found" };
  if (row.actor_id !== actor) return { valid: false, reason: "actor_mismatch" };
  if (row.lease_token !== credentials.token) return { valid: false, reason: "token_mismatch" };
  if (Number(row.generation) !== credentials.generation) return { valid: false, reason: "generation_mismatch" };
  const expiresAt = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.parse(nowIso)) {
    return { valid: false, reason: "lease_expired" };
  }
  if (row.task_status !== "failed" || row.recovery_state !== "awaiting_reconciliation" ||
      Number(row.has_unknown_effect) !== 1) {
    return { valid: false, reason: "task_not_reconcilable" };
  }
  return {
    valid: true,
    taskId: id,
    actorId: actor,
    generation: credentials.generation,
    expiresAt: row.expires_at,
    checkedAt: nowIso
  };
}
