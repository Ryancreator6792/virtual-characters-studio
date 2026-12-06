
const TASK_SUMMARY_SQL = `
  SELECT
    status,
    COUNT(*) AS task_count,
    SUM(
      CASE WHEN attempts > 1 THEN 1 ELSE 0 END
    ) AS retried_tasks,
    MAX(created_at) AS latest_created_at,
    MAX(started_at) AS latest_started_at,
    MAX(completed_at) AS latest_completed_at
  FROM agent_tasks
  GROUP BY status
  ORDER BY task_count DESC
`;

function normalizeCount(value) {
  const number = Number(value ?? 0);

  if (!Number.isSafeInteger(number) || number < 0) {
    return 0;
  }

  return number;
}

function normalizeTimestamp(value) {
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

export async function getAgentTaskSummary({ db } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Agent task database is unavailable.");
  }

  let result;

  try {
    result = await db
      .prepare(TASK_SUMMARY_SQL)
      .all();
  } catch {
    throw new Error("Agent task summary query failed.");
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid agent task query result.");
  }

  const statuses = result.results.map((row) => ({
    status:
      typeof row.status === "string"
        ? row.status.slice(0, 50)
        : "unknown",
    taskCount: normalizeCount(row.task_count),
    retriedTasks: normalizeCount(row.retried_tasks),
    latestCreatedAt: normalizeTimestamp(row.latest_created_at),
    latestStartedAt: normalizeTimestamp(row.latest_started_at),
    latestCompletedAt: normalizeTimestamp(row.latest_completed_at)
  }));

  const totalTasks = statuses.reduce(
    (sum, item) => sum + item.taskCount,
    0
  );

  const retriedTasks = statuses.reduce(
    (sum, item) => sum + item.retriedTasks,
    0
  );

  function latestTimestamp(field) {
    return statuses
      .map(item => item[field])
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;
  }

  return {
    totalTasks,
    retriedTasks,
    statuses,
    latestCreatedAt: latestTimestamp("latestCreatedAt"),
    latestStartedAt: latestTimestamp("latestStartedAt"),
    latestCompletedAt: latestTimestamp("latestCompletedAt")
  };
}
