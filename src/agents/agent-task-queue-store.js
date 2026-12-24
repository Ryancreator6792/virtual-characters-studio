
const DEFAULT_QUEUE_LIMIT = 20;
const MAX_QUEUE_LIMIT = 50;

const PRIORITIZED_QUEUE_SQL = `
  SELECT
    id,
    agent_role AS agent_id,
    task_type,
    status,
    priority,
    attempts,
    created_at,
    COUNT(*) OVER() AS total_queued_tasks,
    SUM(
      CASE
        WHEN TRIM(COALESCE(agent_role, '')) = '' THEN 1
        ELSE 0
      END
    ) OVER() AS unattributed_queued_tasks
  FROM agent_tasks
  WHERE status = 'queued'
  ORDER BY
    priority DESC,
    datetime(created_at) ASC,
    id ASC
  LIMIT ?
`;

function normalizePositiveInteger(value, fallback, maximum) {
  const number = Number(value ?? fallback);

  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    number > maximum
  ) {
    throw new Error("Queue limit must be a valid positive integer.");
  }

  return number;
}

function normalizeText(value, maximumLength = 128) {
  return typeof value === "string"
    ? value.trim().slice(0, maximumLength)
    : "";
}

function normalizeCount(value) {
  const number = Number(value ?? 0);

  if (!Number.isSafeInteger(number) || number < 0) {
    return 0;
  }

  return number;
}

function normalizePriority(value) {
  const number = Number(value);

  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > 10
  ) {
    return 5;
  }

  return number;
}

function normalizeTimestamp(value) {
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

export async function getPrioritizedAgentTaskQueue({
  db,
  limit = DEFAULT_QUEUE_LIMIT
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Agent task database is unavailable.");
  }

  const safeLimit = normalizePositiveInteger(
    limit,
    DEFAULT_QUEUE_LIMIT,
    MAX_QUEUE_LIMIT
  );

  let result;

  try {
    result = await db
      .prepare(PRIORITIZED_QUEUE_SQL)
      .bind(safeLimit)
      .all();
  } catch {
    throw new Error("Prioritized agent task queue query failed.");
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid prioritized agent task queue result.");
  }

  const totalQueuedTasks = result.results.length > 0
    ? normalizeCount(result.results[0].total_queued_tasks)
    : 0;
  const unattributedQueuedTasks = result.results.length > 0
    ? normalizeCount(result.results[0].unattributed_queued_tasks)
    : 0;
  const tasks = result.results.map(row => ({
    taskId: normalizeCount(row.id),
    agentId: normalizeText(row.agent_id),
    taskType: normalizeText(row.task_type),
    status: normalizeText(row.status, 50),
    priority: normalizePriority(row.priority),
    attempts: normalizeCount(row.attempts),
    createdAt: normalizeTimestamp(row.created_at)
  })).filter(task =>
    task.taskId > 0 &&
    task.agentId.length > 0 &&
    task.status === "queued"
  );

  return {
    generatedAt: new Date().toISOString(),
    policy: {
      type: "deterministic",
      primary: "priority_descending",
      secondary: "created_at_ascending",
      tertiary: "task_id_ascending",
      automaticExecution: false,
      automaticPriorityChanges: false
    },
    limit: safeLimit,
    totalQueuedTasks,
    unattributedQueuedTasks,
    queuedTasksWithNonemptyRole: Math.max(0, totalQueuedTasks - unattributedQueuedTasks),
    returnedTasks: tasks.length,
    tasks
  };
}
