const MIN_LEASE_MS = 5_000;
const MAX_LEASE_MS = 15 * 60_000;

function fail(message) {
  throw new Error("Orchestration attempt lifecycle: " + message);
}
function textValue(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    fail(field + " is invalid.");
  }
  return value.trim();
}
function jsonValue(value, field, max = 16_384) {
  if (value === undefined) return null;
  let serialized;
  try { serialized = JSON.stringify(value); } catch {
    fail(field + " must be JSON serializable.");
  }
  if (typeof serialized !== "string" || serialized.length > max) {
    fail(field + " exceeds the supported JSON size.");
  }
  return serialized;
}
function normalize(row) {
  if (!row || typeof row.attempt_id !== "string" ||
      typeof row.lease_token !== "string" ||
      !Number.isSafeInteger(row.lease_generation) ||
      !["claimed", "running", "completed", "failed", "cancelled", "lease_expired"].includes(row.status)) {
    fail("persisted attempt record is invalid.");
  }
  return {
    attemptId: row.attempt_id,
    planId: row.plan_id,
    taskId: row.task_key,
    assignmentId: row.assignment_id,
    agentId: row.agent_id,
    attemptNumber: row.attempt_number,
    idempotencyKey: row.idempotency_key,
    admissionEventVersion: row.admission_event_version,
    leaseToken: row.lease_token,
    leaseGeneration: row.lease_generation,
    leaseExpiresAt: row.lease_expires_at,
    status: row.status,
    result: row.result_json == null ? null : JSON.parse(row.result_json),
    checkpoint: row.checkpoint_json == null ? null : JSON.parse(row.checkpoint_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Starts, renews, or finalizes one attempt using its current fencing token.
 * Every state change and its append-only audit event are committed in one D1 batch.
 */
export async function transitionAgentOrchestrationAttempt({
  db, attemptId, leaseToken, leaseGeneration, operation, idempotencyKey,
  now = Date.now(), leaseDurationMs = 60_000, result, checkpoint,
  reasonCode = "agent_execution_lifecycle", cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    fail("a D1 database with atomic batch support is required.");
  }
  const id = textValue(attemptId, "attemptId", 96);
  const token = textValue(leaseToken, "leaseToken", 128);
  const key = textValue(idempotencyKey, "idempotencyKey");
  const reason = textValue(reasonCode, "reasonCode", 128);
  if (!Number.isSafeInteger(leaseGeneration) || leaseGeneration < 1 ||
      !Number.isSafeInteger(now) || now < 0) {
    fail("lease generation or trusted time is invalid.");
  }
  if (!["start", "renew", "complete", "fail", "cancel"].includes(operation)) {
    fail("unsupported lifecycle operation.");
  }
  if (operation === "renew" &&
      (!Number.isSafeInteger(leaseDurationMs) ||
       leaseDurationMs < MIN_LEASE_MS || leaseDurationMs > MAX_LEASE_MS)) {
    fail("lease duration is outside the permitted bounds.");
  }
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    fail("a secure UUID provider is required.");
  }
  const resultJson = operation === "complete" || operation === "fail"
    ? jsonValue(result ?? {}, "result") : null;
  const checkpointJson = checkpoint === undefined ? null : jsonValue(checkpoint, "checkpoint");
  const nowIso = new Date(now).toISOString();
  const nextExpiry = operation === "renew"
    ? new Date(now + leaseDurationMs).toISOString() : null;
  const eventId = cryptoProvider.randomUUID();
  if (typeof eventId !== "string" || !/^[0-9a-f-]{36}$/i.test(eventId)) {
    fail("secure lifecycle event identity generation failed.");
  }

  const existingEvent = await db.prepare(`
    SELECT event_id, event_type, status, lease_generation, metadata_json
    FROM agent_orchestration_attempt_events
    WHERE attempt_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(id, key).first();
  if (existingEvent) {
    let metadata;
    try { metadata = JSON.parse(existingEvent.metadata_json); } catch {
      fail("stored lifecycle event metadata is invalid.");
    }
    if (metadata.operation !== operation || existingEvent.lease_generation !== leaseGeneration ||
        metadata.reasonCode !== reason || metadata.resultJson !== resultJson ||
        metadata.checkpointJson !== checkpointJson) {
      fail("idempotency key conflicts with a different lifecycle request.");
    }
    const row = await db.prepare(`
      SELECT attempt_id, plan_id, task_key, assignment_id, agent_id, attempt_number,
        idempotency_key, admission_event_version, lease_token, lease_generation,
        lease_expires_at, status, result_json, checkpoint_json, created_at, updated_at
      FROM agent_orchestration_attempts WHERE attempt_id = ? LIMIT 1
    `).bind(id).first();
    return { created: false, replayed: true, eventId: existingEvent.event_id,
      attempt: normalize(row), safety: { toolInvoked: false, externalProviderCalls: false } };
  }

  const current = await db.prepare(`
    SELECT attempt_id, status, lease_token, lease_generation, lease_expires_at
    FROM agent_orchestration_attempts WHERE attempt_id = ? LIMIT 1
  `).bind(id).first();
  if (!current || current.lease_token !== token ||
      current.lease_generation !== leaseGeneration ||
      !["claimed", "running"].includes(current.status) ||
      Date.parse(current.lease_expires_at) <= now) {
    fail("attempt is missing, expired, terminal, or fenced by a newer lease.");
  }
  if (operation === "start" && current.status !== "claimed") {
    fail("only a claimed attempt can be started.");
  }
  if (operation !== "start" && current.status !== "running") {
    fail("only a running attempt can be renewed or finalized.");
  }

  const nextStatus = operation === "start" || operation === "renew" ? "running" : operation === "complete" ? "completed" : operation === "fail" ? "failed" : "cancelled";
  const eventType = operation === "start" ? "attempt_started" : operation === "renew" ? "lease_renewed" : "attempt_" + nextStatus;
  const metadataJson = JSON.stringify({
    operation, reasonCode: reason, resultJson, checkpointJson,
    previousLeaseExpiresAt: current.lease_expires_at,
    nextLeaseExpiresAt: nextExpiry
  });
  let update;
  if (operation === "renew") {
    update = db.prepare(`
      UPDATE agent_orchestration_attempts
      SET lease_expires_at = ?, updated_at = ?, lifecycle_nonce = ?
      WHERE attempt_id = ? AND lease_token = ? AND lease_generation = ?
        AND status = 'running' AND lease_expires_at > ?
    `).bind(nextExpiry, nowIso, eventId, id, token, leaseGeneration, nowIso);
  } else if (operation === "start") {
    update = db.prepare(`
      UPDATE agent_orchestration_attempts SET status = 'running', updated_at = ?, lifecycle_nonce = ?
      WHERE attempt_id = ? AND lease_token = ? AND lease_generation = ?
        AND status = 'claimed' AND lease_expires_at > ?
    `).bind(nowIso, eventId, id, token, leaseGeneration, nowIso);
  } else {
    update = db.prepare(`
      UPDATE agent_orchestration_attempts
      SET status = ?, result_json = ?, checkpoint_json = ?, updated_at = ?, lifecycle_nonce = ?
      WHERE attempt_id = ? AND lease_token = ? AND lease_generation = ?
        AND status = 'running' AND lease_expires_at > ?
    `).bind(nextStatus, resultJson, checkpointJson, nowIso, eventId, id, token, leaseGeneration, nowIso);
  }
  const append = db.prepare(`
    INSERT INTO agent_orchestration_attempt_events (
      event_id, attempt_id, event_sequence, event_type, status,
      lease_generation, idempotency_key, metadata_json
    )
    SELECT ?, ?, COALESCE((SELECT MAX(event_sequence) + 1
      FROM agent_orchestration_attempt_events WHERE attempt_id = ?), 1),
      ?, ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM agent_orchestration_attempts
      WHERE attempt_id = ? AND lease_token = ? AND lease_generation = ?
        AND status = ? AND updated_at = ? AND lifecycle_nonce = ?
    )
  `).bind(eventId, id, id, eventType, nextStatus, leaseGeneration, key,
    metadataJson, id, token, leaseGeneration, nextStatus, nowIso, eventId);
  await db.batch([update, append]);

  const [stored, event] = await Promise.all([
    db.prepare(`
      SELECT attempt_id, plan_id, task_key, assignment_id, agent_id, attempt_number,
        idempotency_key, admission_event_version, lease_token, lease_generation,
        lease_expires_at, status, result_json, checkpoint_json, created_at, updated_at
      FROM agent_orchestration_attempts WHERE attempt_id = ? LIMIT 1
    `).bind(id).first(),
    db.prepare(`
      SELECT event_id, event_sequence, event_type, status, lease_generation, idempotency_key
      FROM agent_orchestration_attempt_events
      WHERE attempt_id = ? AND idempotency_key = ? LIMIT 1
    `).bind(id, key).first()
  ]);
  if (!stored || !event || event.event_id !== eventId ||
      stored.lease_token !== token || stored.lease_generation !== leaseGeneration ||
      stored.status !== nextStatus ||
      (operation === "renew" && stored.lease_expires_at !== nextExpiry)) {
    fail("lifecycle transition was rejected or its persisted evidence did not match.");
  }
  return { created: true, replayed: false, eventId, eventSequence: event.event_sequence,
    attempt: normalize(stored), safety: { toolInvoked: false, externalProviderCalls: false } };
}

/**
 * Reads and verifies the complete lifecycle stream against the current attempt.
 * Sequence continuity alone is insufficient: event order and final projection
 * must also agree with the durable attempt row.
 */
export async function listAgentOrchestrationAttemptEvents({ db, attemptId } = {}) {
  if (!db || typeof db.prepare !== "function") fail("a D1 database is required.");
  const id = textValue(attemptId, "attemptId", 96);
  const attemptRow = await db.prepare(`
    SELECT attempt_id, plan_id, task_key, assignment_id, agent_id, attempt_number,
      idempotency_key, admission_event_version, lease_token, lease_generation,
      lease_expires_at, status, result_json, checkpoint_json, created_at, updated_at
    FROM agent_orchestration_attempts WHERE attempt_id = ? LIMIT 1
  `).bind(id).first();
  if (!attemptRow) fail("attempt does not exist.");
  const attempt = normalize(attemptRow);
  const rows = await db.prepare(`
    SELECT event_id, attempt_id, event_sequence, event_type, status,
      lease_generation, idempotency_key, metadata_json, created_at
    FROM agent_orchestration_attempt_events
    WHERE attempt_id = ? ORDER BY event_sequence ASC
  `).bind(id).all();
  if (!rows || !Array.isArray(rows.results)) fail("lifecycle event readback is invalid.");

  let projectedStatus = "claimed";
  let terminalSeen = false;
  let projectedLeaseExpiresAt = null;
  const events = rows.results.map((row, index) => {
    if (row.attempt_id !== id || row.event_sequence !== index + 1 ||
        typeof row.event_id !== "string" || !row.event_id ||
        typeof row.idempotency_key !== "string" || !row.idempotency_key ||
        row.lease_generation !== attempt.leaseGeneration) {
      fail("lifecycle event sequence, identity, or lease generation is invalid.");
    }
    let metadata;
    try { metadata = JSON.parse(row.metadata_json); } catch {
      fail("lifecycle event metadata is invalid.");
    }
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) ||
        typeof metadata.operation !== "string" || typeof metadata.reasonCode !== "string") {
      fail("lifecycle event metadata shape is invalid.");
    }
    const expected = {
      start: { eventType: "attempt_started", status: "running", from: "claimed" },
      renew: { eventType: "lease_renewed", status: "running", from: "running" },
      complete: { eventType: "attempt_completed", status: "completed", from: "running" },
      fail: { eventType: "attempt_failed", status: "failed", from: "running" },
      cancel: { eventType: "attempt_cancelled", status: "cancelled", from: "running" }
    }[metadata.operation];
    if (!expected || row.event_type !== expected.eventType ||
        row.status !== expected.status || projectedStatus !== expected.from || terminalSeen) {
      fail("lifecycle event violates the attempt state machine.");
    }
    if (metadata.operation === "start") {
      if (typeof metadata.previousLeaseExpiresAt !== "string" ||
          !Number.isFinite(Date.parse(metadata.previousLeaseExpiresAt)) ||
          metadata.previousLeaseExpiresAt !== attempt.leaseExpiresAt ||
          metadata.nextLeaseExpiresAt !== null) {
        fail("initial lease expiry evidence is invalid.");
      }
      projectedLeaseExpiresAt = metadata.previousLeaseExpiresAt;
    } else if (metadata.operation === "renew") {
      if (typeof metadata.previousLeaseExpiresAt !== "string" ||
          typeof metadata.nextLeaseExpiresAt !== "string" ||
          !Number.isFinite(Date.parse(metadata.previousLeaseExpiresAt)) ||
          !Number.isFinite(Date.parse(metadata.nextLeaseExpiresAt)) ||
          metadata.previousLeaseExpiresAt !== projectedLeaseExpiresAt ||
          Date.parse(metadata.nextLeaseExpiresAt) <= Date.parse(metadata.previousLeaseExpiresAt)) {
        fail("lease renewal evidence is invalid or does not continue the prior lease.");
      }
      projectedLeaseExpiresAt = metadata.nextLeaseExpiresAt;
    } else {
      if (typeof metadata.previousLeaseExpiresAt !== "string" ||
          !Number.isFinite(Date.parse(metadata.previousLeaseExpiresAt)) ||
          metadata.previousLeaseExpiresAt !== projectedLeaseExpiresAt ||
          metadata.nextLeaseExpiresAt !== null) {
        fail("terminal lease expiry evidence does not match the prior lease.");
      }
      if (["complete", "fail"].includes(metadata.operation) &&
          typeof metadata.resultJson !== "string") {
        fail("terminal result evidence is missing.");
      }
      if (metadata.operation === "complete" || metadata.operation === "fail") {
        if (metadata.resultJson !== attemptRow.result_json ||
            metadata.checkpointJson !== attemptRow.checkpoint_json) {
          fail("terminal result or checkpoint evidence does not match the persisted attempt.");
        }
      } else if (metadata.checkpointJson !== attemptRow.checkpoint_json) {
        fail("terminal checkpoint evidence does not match the persisted attempt.");
      }
    }
    projectedStatus = expected.status;
    terminalSeen = ["completed", "failed", "cancelled"].includes(projectedStatus);
    return { eventId: row.event_id, sequence: row.event_sequence,
      eventType: row.event_type, status: row.status,
      leaseGeneration: row.lease_generation, idempotencyKey: row.idempotency_key,
      metadata, createdAt: row.created_at };
  });

  const allowedUnchangedExpiry = attempt.status === "lease_expired" &&
    ["claimed", "running"].includes(projectedStatus);
  if (projectedStatus !== attempt.status && !allowedUnchangedExpiry) {
    fail("lifecycle event projection does not match the persisted attempt status.");
  }
  if (events.length > 0 && projectedLeaseExpiresAt !== attempt.leaseExpiresAt) {
    fail("lifecycle lease expiry projection does not match the persisted attempt.");
  }
  if (attempt.status === "claimed" && events.length !== 0) {
    fail("claimed attempt cannot contain lifecycle events.");
  }
  return { attemptId: id, attempt, events,
    projection: { status: projectedStatus, terminal: terminalSeen },
    integrity: { verified: true, readOnly: true } };
}
