import {
  getAgent,
  isAgentPermissionGranted
} from "./agent-registry.js";

import {
  createTaskRequestFingerprint
} from "./agent-task-recovery-policy.js";

const TASK_COLUMNS = `
  id, project_id, character_id, content_id, agent_role, task_type,
  input_data, output_data, status, priority, attempts, error_message,
  created_at, started_at, completed_at, idempotency_scope,
  idempotency_key, request_fingerprint
`;

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required.`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum length.`);
  }
  return normalized;
}

function optionalId(value, field) {
  if (value === null || value === undefined) return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${field} must be a positive integer or null.`);
  }
  return id;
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

async function readTaskById(db, id) {
  return db.prepare(`
    SELECT ${TASK_COLUMNS}
    FROM agent_tasks
    WHERE id = ?
    LIMIT 1
  `).bind(id).first();
}

async function readTaskByKey(db, scope, key) {
  return db.prepare(`
    SELECT ${TASK_COLUMNS}
    FROM agent_tasks
    WHERE idempotency_scope = ?
      AND idempotency_key = ?
    LIMIT 1
  `).bind(scope, key).first();
}

/**
 * Creates a task once per (idempotencyScope, idempotencyKey).
 * The unique partial index from migration 0006 is the concurrency authority.
 * A reused key with a different immutable request fingerprint is rejected.
 */
export async function createIdempotentAgentTask({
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
  validateDatabase(db);

  const creatorId = requiredText(creatorAgentId, "creatorAgentId");
  const assignedAgentId = requiredText(agentId, "agentId");
  const scope = requiredText(idempotencyScope, "idempotencyScope");
  const key = requiredText(idempotencyKey, "idempotencyKey", 256);
  const safeTaskType = requiredText(taskType, "taskType");

  const creator = getAgent(creatorId);
  const assignedAgent = getAgent(assignedAgentId);
  if (!creator || !creator.enabled) {
    throw new Error("Task creator agent is unavailable.");
  }
  if (!isAgentPermissionGranted(creatorId, "create_task")) {
    throw new Error("Task creator does not have permission.");
  }
  if (!assignedAgent || !assignedAgent.enabled) {
    throw new Error("Assigned agent is unavailable.");
  }

  const serializedInput = serializeInput(inputData);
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
  const fingerprint = await createTaskRequestFingerprint(request, cryptoProvider);

  const result = await db.prepare(`
    INSERT INTO agent_tasks (
      project_id, character_id, content_id, agent_role, task_type,
      input_data, status, priority, idempotency_scope, idempotency_key,
      request_fingerprint
    )
    VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)
    ON CONFLICT(idempotency_scope, idempotency_key)
      WHERE idempotency_scope IS NOT NULL AND idempotency_key IS NOT NULL
    DO NOTHING
  `).bind(
    safeProjectId, safeCharacterId, safeContentId, assignedAgentId,
    safeTaskType, serializedInput, safePriority, scope, key, fingerprint
  ).run();

  if (Number(result.meta?.changes ?? 0) === 1) {
    const id = result.meta?.last_row_id;
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error("Task creation did not return an ID.");
    }
    const row = await readTaskById(db, id);
    if (!row || row.request_fingerprint !== fingerprint) {
      throw new Error("Created task could not be verified.");
    }
    return { created: true, reused: false, task: normalizeTask(row) };
  }

  const existing = await readTaskByKey(db, scope, key);
  if (!existing) {
    throw new Error("Idempotent task conflict could not be resolved.");
  }
  if (existing.request_fingerprint !== fingerprint) {
    throw new Error("Idempotency key conflict: request fingerprint does not match.");
  }

  return { created: false, reused: true, task: normalizeTask(existing) };
}
