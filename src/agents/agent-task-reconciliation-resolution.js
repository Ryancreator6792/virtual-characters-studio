function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }
}
function requiredText(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new Error(field + " is invalid.");
  return value.trim();
}
function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(field + " must be a positive integer.");
  return value;
}
function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function credentials(token, generation) {
  const value = requiredText(token, "lease token", 64);
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error("lease token must be 32 bytes of lowercase hexadecimal.");
  return { token: value, generation: positiveInteger(generation, "generation") };
}
function createEventId(cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") throw new Error("A cryptographically secure random source is required.");
  const bytes = new Uint8Array(16);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Atomically records evidence-based resolution of one unknown side effect.
 * This primitive does not authenticate actorId; callers must authenticate and
 * authorize the owner before invocation. It never resumes or retries a task.
 */
export async function resolveAgentTaskEffectWithReconciliationLease({
  db, taskId, effectId, actorId, token, generation, operationKey,
  requestFingerprint, resolution, now = Date.now(),
  eventIdFactory = createEventId
} = {}) {
  validateDatabase(db);
  const id = positiveInteger(taskId, "taskId");
  const effect = positiveInteger(effectId, "effectId");
  const actor = requiredText(actorId, "actorId", 128);
  const lease = credentials(token, generation);
  const key = requiredText(operationKey, "operationKey");
  const fingerprint = requiredText(requestFingerprint, "requestFingerprint", 64);
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error("requestFingerprint must be 64 lowercase hexadecimal characters.");
  const target = resolution === "applied" ? "reconciled_applied"
    : resolution === "not_applied" ? "reconciled_not_applied" : null;
  if (!target) throw new Error("resolution must be applied or not_applied.");
  const nowIso = normalizeNow(now);
  if (typeof eventIdFactory !== "function") throw new Error("A trusted event ID factory is required.");
  const eventId = requiredText(eventIdFactory(), "eventId", 32);
  if (!/^[0-9a-f]{32}$/.test(eventId)) throw new Error("eventId must be 16 bytes of lowercase hexadecimal.");

  const transition = db.prepare(`
    UPDATE agent_task_effects
    SET state = ?, updated_at = ?, resolved_at = ?
    WHERE id = ? AND task_id = ? AND state = 'unknown'
      AND operation_key = ? AND request_fingerprint = ?
      AND EXISTS (
        SELECT 1 FROM agent_tasks task
        JOIN agent_task_reconciliation_leases lease ON lease.task_id = task.id
        WHERE task.id = agent_task_effects.task_id
          AND task.status = 'failed'
          AND task.recovery_state = 'awaiting_reconciliation'
          AND lease.actor_id = ? AND lease.lease_token = ?
          AND lease.generation = ? AND lease.expires_at > ?
      )
  `).bind(target, nowIso, nowIso, effect, id, key, fingerprint,
    actor, lease.token, lease.generation, nowIso);

  const audit = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT ?, lease.task_id, lease.actor_id, 'effect_resolved',
           lease.generation, lease.expires_at, ?
    FROM agent_task_reconciliation_leases lease
    JOIN agent_tasks task ON task.id = lease.task_id
    JOIN agent_task_effects effect ON effect.task_id = task.id
    WHERE task.id = ? AND effect.id = ? AND effect.state = ?
      AND effect.operation_key = ? AND effect.request_fingerprint = ?
      AND lease.actor_id = ? AND lease.lease_token = ?
      AND lease.generation = ? AND lease.expires_at > ?
      AND task.status = 'failed' AND task.recovery_state = 'awaiting_reconciliation'
  `).bind(eventId, nowIso, id, effect, target, key, fingerprint,
    actor, lease.token, lease.generation, nowIso);

  const release = db.prepare(`
    UPDATE agent_task_reconciliation_leases
    SET actor_id = NULL, lease_token = NULL, expires_at = NULL, updated_at = ?
    WHERE task_id = ? AND actor_id = ? AND lease_token = ?
      AND generation = ? AND expires_at > ?
      AND EXISTS (
        SELECT 1 FROM agent_task_effects effect
        WHERE effect.task_id = agent_task_reconciliation_leases.task_id
          AND effect.id = ? AND effect.state = ?
          AND effect.operation_key = ? AND effect.request_fingerprint = ?
      )
      AND EXISTS (
        SELECT 1 FROM agent_task_reconciliation_audit audit
        WHERE audit.event_id = ? AND audit.task_id = agent_task_reconciliation_leases.task_id
          AND audit.event_type = 'effect_resolved'
      )
  `).bind(nowIso, id, actor, lease.token, lease.generation, nowIso,
    effect, target, key, fingerprint, eventId);

  // Force batch rollback if a successful state transition lacks its audit receipt.
  const auditGuard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT NULL, ?, ?, 'effect_resolved', ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM agent_task_effects
      WHERE id = ? AND task_id = ? AND state = ?)
      AND NOT EXISTS (SELECT 1 FROM agent_task_reconciliation_audit WHERE event_id = ?)
      AND EXISTS (SELECT 1 FROM agent_task_reconciliation_leases
        WHERE task_id = ? AND actor_id = ? AND lease_token = ?
          AND generation = ? AND expires_at > ?)
  `).bind(id, actor, lease.generation, nowIso, nowIso, effect, id, target, eventId,
    id, actor, lease.token, lease.generation, nowIso);

  // If release did not happen, the still-held exact lease causes a constraint failure.
  const releaseGuard = db.prepare(`
    INSERT INTO agent_task_reconciliation_audit
      (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
    SELECT NULL, ?, ?, 'effect_resolved', ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM agent_task_reconciliation_audit WHERE event_id = ?)
      AND EXISTS (SELECT 1 FROM agent_task_reconciliation_leases
        WHERE task_id = ? AND actor_id = ? AND lease_token = ?
          AND generation = ? AND expires_at > ?)
  `).bind(id, actor, lease.generation, nowIso, nowIso, eventId,
    id, actor, lease.token, lease.generation, nowIso);

  const results = await db.batch([transition, audit, auditGuard, release, releaseGuard]);
  const changed = Number(results?.[0]?.meta?.changes ?? 0);
  if (changed === 0) return { resolved: false, reason: "lease_or_effect_not_current", taskId: id, effectId: effect };
  if (changed !== 1 || Number(results?.[1]?.meta?.changes ?? 0) !== 1 ||
      Number(results?.[2]?.meta?.changes ?? 0) !== 1) {
    throw new Error("Atomic reconciliation resolution receipt is inconsistent.");
  }
  return { resolved: true, taskId: id, effectId: effect, state: target,
    generation: lease.generation, observedAt: nowIso, audit: { eventId, recorded: true },
    taskResumed: false, retryScheduled: false, providerInvoked: false };
}
