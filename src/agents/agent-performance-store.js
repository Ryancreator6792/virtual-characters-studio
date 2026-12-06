
const QUEUED_STALE_AFTER_HOURS = 24;
const PROCESSING_STALE_AFTER_MINUTES = 30;
const PERFORMANCE_RESULT_LIMIT = 100;

const AGENT_PERFORMANCE_SQL = `
  SELECT
    agent_role AS agent_id,

    COUNT(*) AS total_tasks,

    SUM(
      CASE WHEN status = 'completed' THEN 1 ELSE 0 END
    ) AS completed_tasks,

    SUM(
      CASE WHEN status = 'failed' THEN 1 ELSE 0 END
    ) AS failed_tasks,

    SUM(
      CASE WHEN status = 'queued' THEN 1 ELSE 0 END
    ) AS queued_tasks,

    SUM(
      CASE WHEN status = 'processing' THEN 1 ELSE 0 END
    ) AS processing_tasks,

    SUM(
      CASE WHEN attempts > 1 THEN 1 ELSE 0 END
    ) AS retried_tasks,

    SUM(
      CASE
        WHEN status = 'queued'
          AND datetime(created_at) <= datetime(
            'now',
            '-${QUEUED_STALE_AFTER_HOURS} hours'
          )
        THEN 1

        WHEN status = 'processing'
          AND started_at IS NOT NULL
          AND datetime(started_at) <= datetime(
            'now',
            '-${PROCESSING_STALE_AFTER_MINUTES} minutes'
          )
        THEN 1

        ELSE 0
      END
    ) AS stale_tasks,

    MAX(created_at) AS latest_created_at,
    MAX(completed_at) AS latest_completed_at,

    AVG(
      CASE
        WHEN status IN ('completed', 'failed')
          AND started_at IS NOT NULL
          AND completed_at IS NOT NULL
          AND julianday(completed_at) >= julianday(started_at)
        THEN (
          julianday(completed_at) - julianday(started_at)
        ) * 86400
        ELSE NULL
      END
    ) AS average_duration_seconds

  FROM agent_tasks

  WHERE
    agent_role IS NOT NULL
    AND TRIM(agent_role) != ''

  GROUP BY agent_role

  ORDER BY total_tasks DESC, agent_id ASC

  LIMIT ${PERFORMANCE_RESULT_LIMIT}
`;

function normalizeCount(value) {
  const number = Number(value ?? 0);

  if (!Number.isSafeInteger(number) || number < 0) {
    return 0;
  }

  return number;
}

function normalizeText(value, maxLength = 128) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(0, maxLength);
}

function normalizeTimestamp(value) {
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

function normalizeDuration(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return null;
  }

  return Math.round(number);
}

function calculateRate(numerator, denominator) {
  if (denominator <= 0) {
    return null;
  }

  return Math.round((numerator / denominator) * 10000) / 100;
}

function normalizeAgentPerformance(row) {
  const completedTasks = normalizeCount(row.completed_tasks);
  const failedTasks = normalizeCount(row.failed_tasks);
  const resolvedTasks = completedTasks + failedTasks;

  return {
    agentId: normalizeText(row.agent_id),
    totalTasks: normalizeCount(row.total_tasks),
    completedTasks,
    failedTasks,
    queuedTasks: normalizeCount(row.queued_tasks),
    processingTasks: normalizeCount(row.processing_tasks),
    retriedTasks: normalizeCount(row.retried_tasks),
    staleTasks: normalizeCount(row.stale_tasks),

    resolvedTasks,

    successRate: calculateRate(
      completedTasks,
      resolvedTasks
    ),

    failureRate: calculateRate(
      failedTasks,
      resolvedTasks
    ),

    averageDurationSeconds: normalizeDuration(
      row.average_duration_seconds
    ),

    latestCreatedAt: normalizeTimestamp(
      row.latest_created_at
    ),

    latestCompletedAt: normalizeTimestamp(
      row.latest_completed_at
    )
  };
}

export async function getAgentPerformanceSummary({ db } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Agent performance database is unavailable.");
  }

  let result;

  try {
    result = await db
      .prepare(AGENT_PERFORMANCE_SQL)
      .all();
  } catch {
    throw new Error("Agent performance query failed.");
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid agent performance query result.");
  }

  const agents = result.results
    .map(normalizeAgentPerformance)
    .filter(agent => agent.agentId.length > 0);

  const totals = agents.reduce(
    (summary, agent) => {
      summary.totalTasks += agent.totalTasks;
      summary.completedTasks += agent.completedTasks;
      summary.failedTasks += agent.failedTasks;
      summary.queuedTasks += agent.queuedTasks;
      summary.processingTasks += agent.processingTasks;
      summary.retriedTasks += agent.retriedTasks;
      summary.staleTasks += agent.staleTasks;
      summary.resolvedTasks += agent.resolvedTasks;

      return summary;
    },
    {
      totalTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      queuedTasks: 0,
      processingTasks: 0,
      retriedTasks: 0,
      staleTasks: 0,
      resolvedTasks: 0
    }
  );

  return {
    generatedAt: new Date().toISOString(),

    agentCount: agents.length,

    thresholds: {
      queuedHours: QUEUED_STALE_AFTER_HOURS,
      processingMinutes: PROCESSING_STALE_AFTER_MINUTES
    },

    totals: {
      ...totals,

      successRate: calculateRate(
        totals.completedTasks,
        totals.resolvedTasks
      ),

      failureRate: calculateRate(
        totals.failedTasks,
        totals.resolvedTasks
      )
    },

    agents
  };
}
