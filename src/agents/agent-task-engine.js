
import {
  getAgent,
  isAgentPermissionGranted
} from "./agent-registry.js";

const TASK_COLUMNS = `
  id,
  project_id,
  character_id,
  content_id,
  agent_role,
  task_type,
  input_data,
  output_data,
  status,
  priority,
  attempts,
  error_message,
  created_at,
  started_at,
  completed_at
`;

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function safeId(value, fieldName, optional = false) {
  if (optional && value === null) return null;

  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }

  return id;
}

function safeText(value, fieldName, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${fieldName} is required.`);
  }

  const normalized = value.trim();

  if (normalized.length > maxLength) {
    throw new Error(`${fieldName} exceeds the maximum length.`);
  }

  return normalized;
}

function safeJsonObject(value, fieldName) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(`${fieldName} must be a JSON object.`);
  }

  let serialized;

  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${fieldName} must be JSON serializable.`);
  }

  if (
    typeof serialized !== "string" ||
    serialized.length > 50000
  ) {
    throw new Error(`${fieldName} exceeds the maximum size.`);
  }

  return serialized;
}

function normalizeTask(row) {
  if (!row) return null;

  let inputData = null;
  let outputData = null;

  try {
    inputData = row.input_data
      ? JSON.parse(row.input_data)
      : null;
  } catch {
    inputData = null;
  }

  try {
    outputData = row.output_data
      ? JSON.parse(row.output_data)
      : null;
  } catch {
    outputData = null;
  }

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

async function getTaskRow(db, taskId) {
  return db.prepare(`
    SELECT ${TASK_COLUMNS}
    FROM agent_tasks
    WHERE id = ?
    LIMIT 1
  `).bind(taskId).first();
}

export async function createAgentTask({
  db,
  creatorAgentId,
  agentId,
  taskType,
  inputData,
  projectId = null,
  characterId = null,
  contentId = null,
  priority = 5
} = {}) {
  validateDatabase(db);

  const creatorId = safeText(
    creatorAgentId,
    "creatorAgentId"
  );

  const assignedAgentId = safeText(
    agentId,
    "agentId"
  );

  const creator = getAgent(creatorId);
  const assignedAgent = getAgent(assignedAgentId);

  if (!creator || !creator.enabled) {
    throw new Error("Task creator agent is unavailable.");
  }

  if (
    !isAgentPermissionGranted(
      creatorId,
      "create_task"
    )
  ) {
    throw new Error("Task creator does not have permission.");
  }

  if (!assignedAgent || !assignedAgent.enabled) {
    throw new Error("Assigned agent is unavailable.");
  }

  const safeTaskType = safeText(
    taskType,
    "taskType"
  );

  const serializedInput = safeJsonObject(
    inputData,
    "inputData"
  );

  const safePriority = Number(priority);

  if (
    !Number.isInteger(safePriority) ||
    safePriority < 1 ||
    safePriority > 10
  ) {
    throw new Error("priority must be an integer from 1 to 10.");
  }

  const safeProjectId = projectId === null
    ? null
    : safeId(projectId, "projectId");

  const safeCharacterId = characterId === null
    ? null
    : safeId(characterId, "characterId");

  const safeContentId = contentId === null
    ? null
    : safeId(contentId, "contentId");

  try {
    const result = await db.prepare(`
      INSERT INTO agent_tasks (
        project_id,
        character_id,
        content_id,
        agent_role,
        task_type,
        input_data,
        status,
        priority
      )
      VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)
    `).bind(
      safeProjectId,
      safeCharacterId,
      safeContentId,
      assignedAgentId,
      safeTaskType,
      serializedInput,
      safePriority
    ).run();

    const taskId = result.meta?.last_row_id;

    if (!taskId) {
      throw new Error("Task creation did not return an ID.");
    }

    const row = await getTaskRow(db, taskId);

    return {
      created: true,
      task: normalizeTask(row)
    };
  } catch {
    throw new Error("Agent task creation failed.");
  }
}

export async function getAgentTask({
  db,
  taskId
} = {}) {
  validateDatabase(db);

  const id = safeId(taskId, "taskId");
  const row = await getTaskRow(db, id);

  return normalizeTask(row);
}

export async function claimAgentTask({
  db,
  taskId,
  agentId
} = {}) {
  validateDatabase(db);

  const id = safeId(taskId, "taskId");
  const safeAgentId = safeText(agentId, "agentId");
  const agent = getAgent(safeAgentId);

  if (!agent || !agent.enabled) {
    throw new Error("Agent is unavailable.");
  }

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET
      status = 'processing',
      started_at = CURRENT_TIMESTAMP,
      attempts = attempts + 1,
      error_message = NULL
    WHERE
      id = ?
      AND agent_role = ?
      AND status = 'queued'
      AND attempts < ?
  `).bind(
    id,
    safeAgentId,
    agent.maxRetries + 1
  ).run();

  if (Number(result.meta?.changes ?? 0) !== 1) {
    return {
      claimed: false,
      reason: "task_not_claimable",
      task: normalizeTask(await getTaskRow(db, id))
    };
  }

  return {
    claimed: true,
    task: normalizeTask(await getTaskRow(db, id))
  };
}

export async function completeAgentTask({
  db,
  taskId,
  agentId,
  outputData
} = {}) {
  validateDatabase(db);

  const id = safeId(taskId, "taskId");
  const safeAgentId = safeText(agentId, "agentId");
  const serializedOutput = safeJsonObject(
    outputData,
    "outputData"
  );

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET
      status = 'completed',
      output_data = ?,
      error_message = NULL,
      completed_at = CURRENT_TIMESTAMP
    WHERE
      id = ?
      AND agent_role = ?
      AND status = 'processing'
  `).bind(
    serializedOutput,
    id,
    safeAgentId
  ).run();

  if (Number(result.meta?.changes ?? 0) !== 1) {
    throw new Error("Task cannot be completed by this agent.");
  }

  return {
    completed: true,
    task: normalizeTask(await getTaskRow(db, id))
  };
}

export async function failAgentTask({
  db,
  taskId,
  agentId,
  errorMessage
} = {}) {
  validateDatabase(db);

  const id = safeId(taskId, "taskId");
  const safeAgentId = safeText(agentId, "agentId");

  const safeError = safeText(
    errorMessage,
    "errorMessage",
    1000
  );

  const result = await db.prepare(`
    UPDATE agent_tasks
    SET
      status = 'failed',
      error_message = ?,
      completed_at = CURRENT_TIMESTAMP
    WHERE
      id = ?
      AND agent_role = ?
      AND status = 'processing'
  `).bind(
    safeError,
    id,
    safeAgentId
  ).run();

  if (Number(result.meta?.changes ?? 0) !== 1) {
    throw new Error("Task cannot be failed by this agent.");
  }

  return {
    failed: true,
    task: normalizeTask(await getTaskRow(db, id))
  };
}
