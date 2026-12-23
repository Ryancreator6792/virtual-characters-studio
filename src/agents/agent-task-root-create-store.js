import {
  getAgent,
  isAgentPermissionGranted
} from "./agent-registry.js";

import {
  canonicalizeTaskRequest,
  createTaskRequestFingerprint
} from "./agent-task-recovery-policy.js";

const TASK_COLUMNS = `
  id, project_id, character_id, content_id, agent_role, task_type,
  input_data, output_data, status, priority, attempts, error_message,
  created_at, started_at, completed_at, idempotency_scope,
  idempotency_key, request_fingerprint
`;

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(field + " is required.");
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(field + " exceeds the maximum length.");
  }
  return normalized;
}

function optionalId(value, field) {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(field + " must be a positive integer or null.");
  }
  return value;
}

function serializeInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("inputData must be a JSON object.");
  }
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error("inputData must be JSON serializable.");
  }
  if (typeof serialized !== "string" || serialized.length > 50000) {
    throw new Error("inputData exceeds the maximum size.");
  }
  return serialized;
}

function normalizeTask(row) {
  if (!row) return null;
  let inputData = null;
  let outputData = null;
  try { inputData = row.input_data ? JSON.parse(row.input_data) : null; } catch {}
  try { outputData = row.output_data ? JSON.parse(row.output_data) : null; } catch {}
  return {
    id: row.id,
    projectId: row.project_id,
    characterId: row.character_id,
    contentId: row.content_id,
    agentId: row.agent_role,
    taskType: row.task_type,
    inputData,
    outputData,
    status: row.status,
    priority: row.priority,
    attempts: row.attempts,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at
  };
}

async function identityDigest(scope, key, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A Web Crypto SHA-256 implementation is required.");
  }
  const bytes = new TextEncoder().encode(scope + "\u0000" + key);
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function assertD1(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
}

/**
 * Creates a root task and its initial lifecycle event + dispatch outbox row
 * in one D1 batch. The caller's scoped idempotency key is the stable identity.
 * Queue delivery remains at-least-once; consumers must deduplicate by eventId.
 */
export async function createAtomicIdempotentRootAgentTask({
  db,
  creatorAgentId,
  agentId,
  taskType,
  inputData,
  projectId = null,
  characterId = null,
  contentId = null,
  priority = 5,
  idempotencyScope,
  idempotencyKey,
  cryptoProvider = globalThis.crypto
} = {}) {
  assertD1(db);

  const creatorId = requiredText(creatorAgentId, "creatorAgentId");
  const assignedAgentId = requiredText(agentId, "agentId");
  const scope = requiredText(idempotencyScope, "idempotencyScope");
  const key = requiredText(idempotencyKey, "idempotencyKey", 256);
  const safeTaskType = requiredText(taskType, "taskType", 128);
  const creator = getAgent(creatorId);
  const assignedAgent = getAgent(assignedAgentId);

  if (!creator || !creator.enabled) throw new Error("Task creator agent is unavailable.");
  if (!isAgentPermissionGranted(creatorId, "create_task")) {
    throw new Error("Task creator does not have permission.");
  }
  if (!assignedAgent || !assignedAgent.enabled) {
    throw new Error("Assigned agent is unavailable.");
  }

  const safePriority = Number(priority);
  if (!Number.isInteger(safePriority) || safePriority < 1 || safePriority > 10) {
    throw new Error("priority must be an integer from 1 to 10.");
  }
  const safeProjectId = optionalId(projectId, "projectId");
  const safeCharacterId = optionalId(characterId, "characterId");
  const safeContentId = optionalId(contentId, "contentId");

  const request = {
    agentId: assignedAgentId,
    taskType: safeTaskType,
    inputData,
    projectId: safeProjectId,
    characterId: safeCharacterId,
    contentId: safeContentId
  };
  const canonicalRequest = canonicalizeTaskRequest(request);
  const canonicalInputData = JSON.parse(canonicalRequest).inputData;
  const serializedInput = JSON.stringify(canonicalInputData);
  if (serializedInput.length > 50000) {
    throw new Error("inputData exceeds the maximum size.");
  }
  const fingerprint = await createTaskRequestFingerprint(request, cryptoProvider);
  const identityHash = await identityDigest(scope, key, cryptoProvider);
  const eventId = "task-created-v1-" + identityHash;
  const dedupeKey = "task-created-v1:" + identityHash;
  const eventDetails = JSON.stringify({ version: 1, requestFingerprint: fingerprint });

  const insertTask = db.prepare(`
    INSERT INTO agent_tasks (
      project_id, character_id, content_id, agent_role, task_type,
      input_data, status, priority, idempotency_scope, idempotency_key,
      request_fingerprint, recovery_state
    )
    SELECT ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, 'ready'
    WHERE NOT EXISTS (
      SELECT 1 FROM agent_task_events e
      WHERE e.event_id = ?
        AND (
          e.event_type IS NOT 'task_created'
          OR e.task_id IS NOT COALESCE((
            SELECT id FROM agent_tasks
            WHERE idempotency_scope = ? AND idempotency_key = ?
          ), -1)
          OR e.lease_generation IS NOT 0
          OR e.stage_key IS NOT NULL
          OR e.correlation_id IS NOT NULL
          OR e.details_json IS NOT ?
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM agent_task_outbox o
      WHERE (o.event_id = ? OR o.dedupe_key = ?)
        AND (
          o.event_id IS NOT ?
          OR o.dedupe_key IS NOT ?
          OR o.event_type IS NOT 'agent_task_dispatch'
          OR o.task_id IS NOT COALESCE((
            SELECT id FROM agent_tasks
            WHERE idempotency_scope = ? AND idempotency_key = ?
          ), -1)
          OR json_valid(o.payload_json) = 0
          OR json_extract(o.payload_json, '$.version') IS NOT 1
          OR json_extract(o.payload_json, '$.taskId') IS NOT o.task_id
          OR json_extract(o.payload_json, '$.eventId') IS NOT o.event_id
        )
    )
    ON CONFLICT(idempotency_scope, idempotency_key)
      WHERE idempotency_scope IS NOT NULL AND idempotency_key IS NOT NULL
    DO NOTHING
  `).bind(
    safeProjectId, safeCharacterId, safeContentId, assignedAgentId,
    safeTaskType, serializedInput, safePriority, scope, key, fingerprint,
    eventId, scope, key, eventDetails,
    eventId, dedupeKey, eventId, dedupeKey, scope, key
  );

  const insertEvent = db.prepare(`
    INSERT INTO agent_task_events (
      event_id, task_id, event_type, lease_generation,
      stage_key, correlation_id, details_json
    )
    SELECT ?, id, 'task_created', 0, NULL, NULL, ?
    FROM agent_tasks
    WHERE idempotency_scope = ? AND idempotency_key = ?
      AND request_fingerprint = ?
    ON CONFLICT(event_id) DO NOTHING
  `).bind(eventId, eventDetails, scope, key, fingerprint);

  const insertOutbox = db.prepare(`
    INSERT INTO agent_task_outbox (
      event_id, task_id, dedupe_key, event_type, payload_json
    )
    SELECT e.event_id, e.task_id, ?, 'agent_task_dispatch',
      json_object('version', 1, 'taskId', e.task_id, 'eventId', e.event_id)
    FROM agent_task_events e
    JOIN agent_tasks t ON t.id = e.task_id
    WHERE e.event_id = ?
      AND t.idempotency_scope = ? AND t.idempotency_key = ?
      AND t.request_fingerprint = ?
      AND e.event_type = 'task_created'
      AND e.lease_generation = 0
      AND e.stage_key IS NULL
      AND e.correlation_id IS NULL
      AND e.details_json = ?
    ON CONFLICT(event_id) DO NOTHING
  `).bind(dedupeKey, eventId, scope, key, fingerprint, eventDetails);

  const batchResults = await db.batch([insertTask, insertEvent, insertOutbox]);

  const row = await db.prepare(`
    SELECT ${TASK_COLUMNS}
    FROM agent_tasks
    WHERE idempotency_scope = ? AND idempotency_key = ?
    LIMIT 1
  `).bind(scope, key).first();

  if (!row) {
    throw new Error("Atomic task creation rejected because the idempotency or event identity conflicts.");
  }
  if (
    row.request_fingerprint !== fingerprint ||
    row.agent_role !== assignedAgentId ||
    row.task_type !== safeTaskType ||
    row.input_data !== serializedInput ||
    row.project_id !== safeProjectId ||
    row.character_id !== safeCharacterId ||
    row.content_id !== safeContentId ||
    row.priority !== safePriority
  ) {
    throw new Error("Idempotency key conflict: request fingerprint does not match.");
  }

  const event = await db.prepare(`
    SELECT event_id, task_id, event_type, lease_generation,
      stage_key, correlation_id, details_json
    FROM agent_task_events WHERE event_id = ? LIMIT 1
  `).bind(eventId).first();

  const outbox = await db.prepare(`
    SELECT event_id, task_id, dedupe_key, event_type, payload_json
    FROM agent_task_outbox WHERE event_id = ? LIMIT 1
  `).bind(eventId).first();

  const expectedPayload = JSON.stringify({
    version: 1,
    taskId: row.id,
    eventId
  });

  if (
    !event ||
    event.task_id !== row.id ||
    event.event_type !== "task_created" ||
    event.lease_generation !== 0 ||
    event.stage_key !== null ||
    event.correlation_id !== null ||
    event.details_json !== eventDetails ||
    !outbox ||
    outbox.task_id !== row.id ||
    outbox.dedupe_key !== dedupeKey ||
    outbox.event_type !== "agent_task_dispatch" ||
    JSON.stringify(JSON.parse(outbox.payload_json)) !== expectedPayload
  ) {
    throw new Error("Atomic task creation post-commit verification failed.");
  }

  const created = Number(batchResults?.[0]?.meta?.changes ?? 0) === 1;

  return {
    created,
    reused: !created,
    task: normalizeTask(row),
    eventId,
    outboxDedupeKey: dedupeKey
  };
}
