function text(value, field, max = 128) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new Error(field + " is invalid.");
  return value.trim();
}
function id(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(field + " is invalid.");
  return value;
}
function iso(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function randomMarker(cryptoProvider) {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("A secure random source is required for the transaction marker.");
  }
  const bytes = new Uint8Array(24);
  cryptoProvider.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function guardSql() {
  return "EXISTS (SELECT 1 FROM agent_tasks p WHERE p.id = ? AND p.agent_role = ? " +
    "AND p.status = 'processing' AND p.lease_token = ? AND p.lease_generation = ? " +
    "AND p.lease_expires_at > ? AND p.stage_key = ? AND p.stage_version = ? " +
    "AND json_extract(p.checkpoint_json, '$.__fanout_commit_token') = ?)";
}
function validate(plan) {
  if (!plan || !plan.parent || !plan.stage || !Array.isArray(plan.children) ||
      plan.children.length < 1 || plan.children.length > 10) throw new Error("A bounded fan-out plan is required.");
  const parent = {
    taskId: id(plan.parent.taskId, "parent.taskId"),
    agentId: text(plan.parent.agentId, "parent.agentId"),
    leaseToken: text(plan.parent.leaseToken, "parent.leaseToken"),
    leaseGeneration: id(plan.parent.leaseGeneration, "parent.leaseGeneration")
  };
  if (parent.leaseToken.length < 16) throw new Error("Parent lease token is invalid.");
  const stage = { key: text(plan.stage.key, "stage.key"), version: text(plan.stage.version, "stage.version", 64) };
  const seen = new Set();
  const seenEventIds = new Set();
  const seenDedupeKeys = new Set();
  const children = plan.children.map(c => {
    const scope = text(c.idempotencyScope, "child scope");
    const key = text(c.idempotencyKey, "child key", 256);
    const identity = scope + "\u0000" + key;
    if (seen.has(identity)) throw new Error("Duplicate child identity.");
    seen.add(identity);
    const eventId = text(c.eventId, "event id", 128);
    if (seenEventIds.has(eventId)) throw new Error("Duplicate event identity.");
    seenEventIds.add(eventId);
    const dedupeKey = text(c.outboxDedupeKey, "outbox dedupe key", 256);
    if (seenDedupeKeys.has(dedupeKey)) throw new Error("Duplicate outbox dedupe identity.");
    seenDedupeKeys.add(dedupeKey);
    if (typeof c.inputDataJson !== "string" || c.inputDataJson.length > 50000) throw new Error("Child input JSON is invalid.");
    const parsed = JSON.parse(c.inputDataJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Child input must be a JSON object.");
    const priority = c.priority === undefined ? 5 : c.priority;
    if (!Number.isInteger(priority) || priority < 1 || priority > 10) throw new Error("Child priority is invalid.");
    return {
      agentId: text(c.agentId, "child agent"), taskType: text(c.taskType, "child task type"),
      projectId: c.projectId == null ? null : id(c.projectId, "projectId"),
      characterId: c.characterId == null ? null : id(c.characterId, "characterId"),
      contentId: c.contentId == null ? null : id(c.contentId, "contentId"),
      inputDataJson: c.inputDataJson, priority, scope, key,
      fingerprint: text(c.requestFingerprint, "request fingerprint", 128),
      eventId, eventType: text(c.eventType, "event type", 80),
      eventDetails: text(c.eventDetails, "event details", 4000),
      dedupeKey,
      outboxEventType: text(c.outboxEventType, "outbox event type", 80),
      outboxPayload: text(c.outboxPayload, "outbox payload", 4000)
    };
  });
  return { parent, stage, children };
}

/** Atomic D1 commit of a fenced parent stage and its child task/event/outbox rows. */
export async function commitAtomicAgentTaskFanOut({
  db, plan, now = Date.now(), cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with batch support is required.");
  }
  const safe = validate(plan);
  const nowIso = iso(now);
  const marker = randomMarker(cryptoProvider);
  const p = safe.parent;
  const s = safe.stage;
  const conflictJson = JSON.stringify(safe.children.map(c => ({
    scope: c.scope,
    key: c.key,
    fingerprint: c.fingerprint,
    agentId: c.agentId,
    taskType: c.taskType,
    inputDataJson: c.inputDataJson,
    projectId: c.projectId,
    characterId: c.characterId,
    contentId: c.contentId,
    priority: c.priority,
    eventId: c.eventId,
    leaseGeneration: p.leaseGeneration,
    eventType: c.eventType,
    eventDetails: c.eventDetails,
    correlationId: String(p.taskId),
    stageKey: s.key,
    dedupeKey: c.dedupeKey,
    outboxEventType: c.outboxEventType,
    outboxPayload: c.outboxPayload
  })));

  const first = db.prepare(
    "UPDATE agent_tasks SET stage_key = ?, stage_version = ?, heartbeat_at = ?, " +
    "checkpoint_json = json_set(CASE WHEN checkpoint_json IS NULL THEN '{}' ELSE checkpoint_json END, '$.__fanout_commit_token', ?) " +
    "WHERE id = ? AND agent_role = ? AND status = 'processing' AND lease_token = ? " +
    "AND lease_generation = ? AND lease_expires_at > ? " +
    "AND (checkpoint_json IS NULL OR (json_valid(checkpoint_json) AND json_type(checkpoint_json) = 'object')) " +
    "AND NOT EXISTS (SELECT 1 FROM json_each(?) AS item JOIN agent_tasks x " +
    "ON x.idempotency_scope = json_extract(item.value, '$.scope') " +
    "AND x.idempotency_key = json_extract(item.value, '$.key') " +
    "WHERE x.request_fingerprint IS NOT json_extract(item.value, '$.fingerprint') " +
    "OR x.agent_role IS NOT json_extract(item.value, '$.agentId') " +
    "OR x.task_type IS NOT json_extract(item.value, '$.taskType') " +
    "OR x.input_data IS NOT json_extract(item.value, '$.inputDataJson') " +
    "OR x.project_id IS NOT json_extract(item.value, '$.projectId') " +
    "OR x.character_id IS NOT json_extract(item.value, '$.characterId') " +
    "OR x.content_id IS NOT json_extract(item.value, '$.contentId') " +
    "OR x.priority IS NOT json_extract(item.value, '$.priority')) " +
    "AND NOT EXISTS (SELECT 1 FROM json_each(?) AS item " +
    "JOIN agent_task_events e ON e.event_id = json_extract(item.value, '$.eventId') " +
    "JOIN agent_tasks child ON child.id = e.task_id " +
    "WHERE e.lease_generation IS NOT json_extract(item.value, '$.leaseGeneration') " +
    "OR e.event_type IS NOT json_extract(item.value, '$.eventType') " +
    "OR e.stage_key IS NOT json_extract(item.value, '$.stageKey') " +
    "OR e.correlation_id IS NOT json_extract(item.value, '$.correlationId') " +
    "OR e.details_json IS NOT json_extract(item.value, '$.eventDetails') " +
    "OR child.idempotency_scope IS NOT json_extract(item.value, '$.scope') " +
    "OR child.idempotency_key IS NOT json_extract(item.value, '$.key') " +
    "OR child.request_fingerprint IS NOT json_extract(item.value, '$.fingerprint')) " +
    "AND NOT EXISTS (SELECT 1 FROM json_each(?) AS item " +
    "JOIN agent_task_outbox x ON x.event_id = json_extract(item.value, '$.eventId') " +
    "OR x.dedupe_key = json_extract(item.value, '$.dedupeKey') " +
    "WHERE x.event_id IS NOT json_extract(item.value, '$.eventId') " +
    "OR x.task_id IS NOT (SELECT task_id FROM agent_task_events " +
    "WHERE event_id = json_extract(item.value, '$.eventId')) " +
    "OR x.dedupe_key IS NOT json_extract(item.value, '$.dedupeKey') " +
    "OR x.event_type IS NOT json_extract(item.value, '$.outboxEventType') " +
    "OR x.payload_json IS NOT json_extract(item.value, '$.outboxPayload'))"
  ).bind(s.key, s.version, nowIso, marker, p.taskId, p.agentId, p.leaseToken,
    p.leaseGeneration, nowIso, conflictJson, conflictJson, conflictJson);

  const guard = [p.taskId, p.agentId, p.leaseToken, p.leaseGeneration, nowIso, s.key, s.version, marker];
  const statements = [first];
  for (const c of safe.children) {
    statements.push(db.prepare(
      "INSERT INTO agent_tasks (project_id, character_id, content_id, agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) " +
      "SELECT ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, 'ready' WHERE " + guardSql() +
      " ON CONFLICT(idempotency_scope, idempotency_key) WHERE idempotency_scope IS NOT NULL AND idempotency_key IS NOT NULL DO NOTHING"
    ).bind(c.projectId, c.characterId, c.contentId, c.agentId, c.taskType, c.inputDataJson,
      c.priority, c.scope, c.key, c.fingerprint, ...guard));
    statements.push(db.prepare(
      "INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation, stage_key, correlation_id, details_json) " +
      "SELECT ?, child.id, ?, ?, ?, ?, ? FROM agent_tasks child WHERE child.idempotency_scope = ? " +
      "AND child.idempotency_key = ? AND child.request_fingerprint = ? AND " + guardSql() + " ON CONFLICT(event_id) DO NOTHING"
    ).bind(c.eventId, c.eventType, p.leaseGeneration, s.key, String(p.taskId), c.eventDetails,
      c.scope, c.key, c.fingerprint, ...guard));
    statements.push(db.prepare(
      "INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json) " +
      "SELECT e.event_id, e.task_id, ?, ?, ? FROM agent_task_events e JOIN agent_tasks child ON child.id = e.task_id " +
      "WHERE e.event_id = ? AND child.idempotency_scope = ? AND child.idempotency_key = ? " +
      "AND child.request_fingerprint = ? AND " + guardSql() + " ON CONFLICT(event_id) DO NOTHING"
    ).bind(c.dedupeKey, c.outboxEventType, c.outboxPayload, c.eventId, c.scope, c.key,
      c.fingerprint, ...guard));
  }

  // Remove the private transaction marker before the atomic batch commits.
  statements.push(db.prepare(
    "UPDATE agent_tasks SET checkpoint_json = json_remove(checkpoint_json, '$.__fanout_commit_token') WHERE " + guardSql()
  ).bind(...guard));

  const results = await db.batch(statements);
  if (Number(results && results[0] && results[0].meta && results[0].meta.changes || 0) !== 1) {
    for (const c of safe.children) {
      const existing = await db.prepare(
        "SELECT request_fingerprint, agent_role, task_type, input_data, project_id, character_id, content_id, priority " +
        "FROM agent_tasks WHERE idempotency_scope = ? AND idempotency_key = ? LIMIT 1"
      ).bind(c.scope, c.key).first();
      if (existing && (existing.request_fingerprint !== c.fingerprint ||
          existing.agent_role !== c.agentId || existing.task_type !== c.taskType ||
          existing.input_data !== c.inputDataJson || existing.project_id !== c.projectId ||
          existing.character_id !== c.characterId || existing.content_id !== c.contentId ||
          existing.priority !== c.priority)) {
        throw new Error("Fan-out conflict: child identity has different immutable input.");
      }
    }
    throw new Error("Fan-out rejected: parent lease is stale, expired, or not owned, or an event/outbox identity conflicts.");
  }

  const committed = [];
  for (const c of safe.children) {
    const row = await db.prepare("SELECT id, request_fingerprint, agent_role, task_type, input_data, project_id, character_id, content_id, priority FROM agent_tasks WHERE idempotency_scope = ? AND idempotency_key = ? LIMIT 1").bind(c.scope, c.key).first();
    const event = await db.prepare("SELECT event_id, task_id, event_type, lease_generation, stage_key, correlation_id, details_json FROM agent_task_events WHERE event_id = ? LIMIT 1").bind(c.eventId).first();
    const outbox = await db.prepare("SELECT event_id, task_id, dedupe_key, event_type, payload_json FROM agent_task_outbox WHERE event_id = ? LIMIT 1").bind(c.eventId).first();
    if (!row || row.request_fingerprint !== c.fingerprint || row.agent_role !== c.agentId ||
        row.task_type !== c.taskType || row.input_data !== c.inputDataJson ||
        row.project_id !== c.projectId || row.character_id !== c.characterId ||
        row.content_id !== c.contentId || row.priority !== c.priority || !event || event.task_id !== row.id ||
        event.event_type !== c.eventType || event.lease_generation !== p.leaseGeneration ||
        event.stage_key !== s.key || event.correlation_id !== String(p.taskId) ||
        event.details_json !== c.eventDetails ||
        !outbox || outbox.task_id !== row.id || outbox.dedupe_key !== c.dedupeKey ||
        outbox.event_type !== c.outboxEventType || outbox.payload_json !== c.outboxPayload) {
      throw new Error("Fan-out post-commit verification failed.");
    }
    committed.push({ taskId: row.id, eventId: c.eventId, dedupeKey: c.dedupeKey });
  }
  return { committed: true, parentTaskId: p.taskId, stageKey: s.key, children: committed };
}
