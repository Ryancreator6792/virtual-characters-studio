const EVENT_TYPES = new Set(["plan_status_changed", "task_status_changed", "progress_note"]);
const STATUSES = new Set(["planned", "running", "blocked", "owner_approval_required", "completed", "failed", "cancelled"]);
const TRANSITIONS = {
  planned: new Set(["running", "blocked", "owner_approval_required", "cancelled"]),
  running: new Set(["blocked", "owner_approval_required", "completed", "failed", "cancelled"]),
  blocked: new Set(["running", "cancelled"]),
  owner_approval_required: new Set(["running", "cancelled"]),
  failed: new Set(["running", "cancelled"]),
  completed: new Set(),
  cancelled: new Set()
};

function requiredText(value, field, maxLength = 256) {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required.");
  const normalized = value.trim();
  if (normalized.length > maxLength) throw new Error(field + " exceeds the maximum length.");
  return normalized;
}
function normalizeEvent(row) {
  if (!row || typeof row.event_id !== "string" ||
      !Number.isSafeInteger(row.event_sequence) || row.event_sequence < 1 ||
      !EVENT_TYPES.has(row.event_type) ||
      (row.status !== null && !STATUSES.has(row.status)) ||
      typeof row.actor !== "string" || typeof row.reason_code !== "string") {
    throw new Error("Stored orchestration event is invalid.");
  }
  let metadata;
  try { metadata = JSON.parse(row.metadata_json); } catch {
    throw new Error("Stored orchestration event metadata is invalid.");
  }
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("Stored orchestration event metadata is invalid.");
  }
  return {
    eventId: row.event_id, planId: row.plan_id, taskId: row.task_key,
    sequence: row.event_sequence, type: row.event_type, status: row.status,
    actor: row.actor, reasonCode: row.reason_code, idempotencyKey: row.idempotency_key,
    metadata, createdAt: row.created_at
  };
}
function sameEvent(event, input) {
  return event.planId === input.planId &&
    event.taskId === (input.taskId ?? null) &&
    event.type === input.type &&
    event.status === (input.status ?? null) &&
    event.actor === input.actor &&
    event.reasonCode === input.reasonCode &&
    JSON.stringify(event.metadata) === JSON.stringify(input.metadata);
}

/**
 * Checks the target's complete existing status history before appending.
 * Optimistic event-sequence control in the INSERT remains the concurrency fence.
 */
async function assertLegalStatusTransition(db, input) {
  if (input.type === "progress_note") return;
  const isPlan = input.type === "plan_status_changed";
  const target = isPlan
    ? await db.prepare("SELECT status FROM agent_orchestration_plans WHERE id = ? LIMIT 1")
      .bind(input.planId).first()
    : await db.prepare("SELECT status FROM agent_orchestration_tasks WHERE plan_id = ? AND task_key = ? LIMIT 1")
      .bind(input.planId, input.taskId).first();
  if (!target || !STATUSES.has(target.status)) {
    throw new Error("Orchestration status event target does not exist or has an invalid status.");
  }
  let current = target.status;
  const stream = await listAgentOrchestrationEvents({ db, planId: input.planId });
  for (const event of stream.events) {
    if ((isPlan && event.type === "plan_status_changed") ||
        (!isPlan && event.type === "task_status_changed" && event.taskId === input.taskId)) {
      if (!TRANSITIONS[current]?.has(event.status)) {
        throw new Error("Stored orchestration status history contains an illegal transition.");
      }
      current = event.status;
    }
  }
  if (!TRANSITIONS[current]?.has(input.status)) {
    throw new Error("Illegal orchestration status transition from " + current + " to " + input.status + ".");
  }
}

/**
 * Appends one immutable lifecycle/progress event using optimistic sequence
 * control. It never changes the plan or task snapshot and never dispatches work.
 */
export async function appendAgentOrchestrationEvent({
  db, planId, taskId = null, type, status = null, actor, reasonCode,
  idempotencyKey, metadata = {}, expectedSequence, cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
  const input = {
    planId: requiredText(planId, "planId"),
    taskId: taskId === null ? null : requiredText(taskId, "taskId"),
    type, status,
    actor: requiredText(actor, "actor", 128),
    reasonCode: requiredText(reasonCode, "reasonCode", 128),
    idempotencyKey: requiredText(idempotencyKey, "idempotencyKey"),
    metadata
  };
  if (!EVENT_TYPES.has(input.type)) throw new Error("Unsupported orchestration event type.");
  if (!Number.isSafeInteger(expectedSequence) || expectedSequence < 0) {
    throw new Error("expectedSequence must be a non-negative integer.");
  }
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("metadata must be a plain object.");
  }
  let metadataJson;
  try { metadataJson = JSON.stringify(metadata); } catch {
    throw new Error("metadata must be JSON serializable.");
  }
  if (typeof metadataJson !== "string" || metadataJson.length > 16000) {
    throw new Error("metadata exceeds the supported size.");
  }
  if (input.type === "progress_note") {
    if (input.taskId !== null || input.status !== null) {
      throw new Error("Progress notes cannot change plan or task status.");
    }
  } else {
    if (!STATUSES.has(input.status)) throw new Error("A valid status is required for status events.");
    if (input.type === "plan_status_changed" && input.taskId !== null) {
      throw new Error("Plan status events cannot target a task.");
    }
    if (input.type === "task_status_changed" && input.taskId === null) {
      throw new Error("Task status events require a task ID.");
    }
  }
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    throw new Error("A secure UUID provider is required.");
  }

  const existingRow = await db.prepare(`
    SELECT event_id, plan_id, task_key, event_sequence, event_type, status,
      actor, reason_code, idempotency_key, metadata_json, created_at
    FROM agent_orchestration_events WHERE plan_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(input.planId, input.idempotencyKey).first();
  if (existingRow) {
    const existing = normalizeEvent(existingRow);
    if (!sameEvent(existing, input)) {
      throw new Error("Idempotency key conflict: orchestration event does not match.");
    }
    return { created: false, reused: true, event: existing };
  }

  await assertLegalStatusTransition(db, input);
  const eventId = cryptoProvider.randomUUID();
  if (typeof eventId !== "string" || !/^[0-9a-f-]{36}$/i.test(eventId)) {
    throw new Error("Secure orchestration event identity generation failed.");
  }
  const statement = db.prepare(`
    INSERT INTO agent_orchestration_events (
      event_id, plan_id, task_key, event_sequence, event_type, status,
      actor, reason_code, idempotency_key, metadata_json
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM agent_orchestration_plans WHERE id = ?)
      AND ? = COALESCE((
        SELECT MAX(event_sequence) FROM agent_orchestration_events WHERE plan_id = ?
      ), 0)
      AND (
        ? IS NULL OR EXISTS (
          SELECT 1 FROM agent_orchestration_tasks WHERE plan_id = ? AND task_key = ?
        )
      )
  `).bind(
    eventId, input.planId, input.taskId, expectedSequence + 1, input.type,
    input.status, input.actor, input.reasonCode, input.idempotencyKey, metadataJson,
    input.planId, expectedSequence, input.planId, input.taskId,
    input.planId, input.taskId
  );
  await db.batch([statement]);

  const stored = await db.prepare(`
    SELECT event_id, plan_id, task_key, event_sequence, event_type, status,
      actor, reason_code, idempotency_key, metadata_json, created_at
    FROM agent_orchestration_events WHERE plan_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(input.planId, input.idempotencyKey).first();
  if (!stored) throw new Error("Orchestration event append was not accepted; sequence or target may have changed.");
  const event = normalizeEvent(stored);
  if (!sameEvent(event, input) || event.sequence !== expectedSequence + 1) {
    throw new Error("Persisted orchestration event does not match the requested event.");
  }
  return { created: true, reused: false, event };
}

/** Reads the append-only event stream and verifies contiguous sequence numbers. */
export async function listAgentOrchestrationEvents({ db, planId } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  const id = requiredText(planId, "planId");
  const result = await db.prepare(`
    SELECT event_id, plan_id, task_key, event_sequence, event_type, status,
      actor, reason_code, idempotency_key, metadata_json, created_at
    FROM agent_orchestration_events WHERE plan_id = ? ORDER BY event_sequence ASC
  `).bind(id).all();
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Orchestration event stream could not be read.");
  }
  const events = result.results.map(normalizeEvent);
  for (let index = 0; index < events.length; index += 1) {
    if (events[index].planId !== id || events[index].sequence !== index + 1) {
      throw new Error("Orchestration event sequence is incomplete or inconsistent.");
    }
  }
  return { events, version: events.length, readOnly: true };
}
