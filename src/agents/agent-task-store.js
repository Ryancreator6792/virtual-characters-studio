
const QUEUED_STALE_AFTER_HOURS = 24;
const PROCESSING_STALE_AFTER_MINUTES = 30;
const STALE_TASK_DETAILS_LIMIT = 50;
const TASK_HISTORY_MAX_LIMIT = 50;

const TASK_SUMMARY_SQL = `
  SELECT
    status,
    COUNT(*) AS task_count,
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
          AND (
            lease_expires_at IS NULL
            OR datetime(lease_expires_at) <= datetime('now')
            OR heartbeat_at IS NULL
            OR datetime(heartbeat_at) <= datetime(
              'now',
              '-${PROCESSING_STALE_AFTER_MINUTES} minutes'
            )
          )
        THEN 1
        ELSE 0
      END
    ) AS stale_tasks,
    SUM(
      CASE
        WHEN status = 'processing'
          AND lease_expires_at IS NOT NULL
          AND datetime(lease_expires_at) <= datetime('now')
        THEN 1 ELSE 0
      END
    ) AS expired_lease_tasks,
    SUM(
      CASE
        WHEN status = 'processing'
          AND (
            lease_expires_at IS NULL
            OR (
              datetime(lease_expires_at) > datetime('now')
              AND heartbeat_at IS NULL
            )
          )
        THEN 1 ELSE 0
      END
    ) AS missing_lease_metadata_tasks,
    SUM(
      CASE
        WHEN status = 'processing'
          AND lease_expires_at IS NOT NULL
          AND datetime(lease_expires_at) > datetime('now')
          AND heartbeat_at IS NOT NULL
          AND datetime(heartbeat_at) <= datetime(
            'now',
            '-${PROCESSING_STALE_AFTER_MINUTES} minutes'
          )
        THEN 1 ELSE 0
      END
    ) AS stale_heartbeat_tasks,
    MAX(created_at) AS latest_created_at,
    MAX(started_at) AS latest_started_at,
    MAX(completed_at) AS latest_completed_at
  FROM agent_tasks
  GROUP BY status
  ORDER BY task_count DESC
`;

const STALE_TASK_DETAILS_SQL = `
  SELECT
    id,
    COUNT(*) OVER() AS total_count,
    agent_role AS agent_id,
    task_type,
    status,
    created_at,
    started_at,
    attempts,
    recovery_state,
    next_attempt_at,
    lease_generation,
    lease_expires_at,
    heartbeat_at,
    CASE
      WHEN status = 'queued' THEN 'queued_age'
      WHEN status = 'processing'
        AND lease_expires_at IS NOT NULL
        AND datetime(lease_expires_at) <= datetime('now')
      THEN 'expired_lease'
      WHEN status = 'processing'
        AND (lease_expires_at IS NULL OR heartbeat_at IS NULL)
      THEN 'missing_lease_metadata'
      WHEN status = 'processing'
        AND lease_expires_at IS NOT NULL
        AND datetime(lease_expires_at) > datetime('now')
        AND heartbeat_at IS NOT NULL
        AND datetime(heartbeat_at) <= datetime('now', '-${PROCESSING_STALE_AFTER_MINUTES} minutes')
      THEN 'stale_heartbeat'
      ELSE NULL
    END AS stale_reason,
    CASE
      WHEN status = 'queued' THEN created_at
      WHEN status = 'processing'
        AND lease_expires_at IS NOT NULL
        AND datetime(lease_expires_at) <= datetime('now')
      THEN lease_expires_at
      WHEN status = 'processing'
        AND (lease_expires_at IS NULL OR heartbeat_at IS NULL)
      THEN COALESCE(heartbeat_at, started_at, created_at)
      WHEN status = 'processing' THEN heartbeat_at
      ELSE NULL
    END AS stale_since
  FROM agent_tasks
  WHERE
    (
      status = 'queued'
      AND datetime(created_at) <= datetime(
        'now',
        '-${QUEUED_STALE_AFTER_HOURS} hours'
      )
    )
    OR
    (
      status = 'processing'
      AND (
        lease_expires_at IS NULL
        OR datetime(lease_expires_at) <= datetime('now')
        OR heartbeat_at IS NULL
        OR datetime(heartbeat_at) <= datetime(
          'now',
          '-${PROCESSING_STALE_AFTER_MINUTES} minutes'
        )
      )
    )
  ORDER BY datetime(stale_since) ASC, id ASC
  LIMIT ${STALE_TASK_DETAILS_LIMIT}
`;

const TASK_HISTORY_SQL = `
  SELECT
    id,
    project_id,
    character_id,
    content_id,
    agent_role AS agent_id,
    task_type,
    status,
    priority,
    attempts,
    created_at,
    started_at,
    completed_at
  FROM agent_tasks
  ORDER BY id DESC
  LIMIT ?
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

function normalizeSafeText(value, maxLength = 128) {
  return typeof value === "string"
    ? value.trim().slice(0, maxLength)
    : "";
}

function normalizeOptionalId(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const number = Number(value);

  return Number.isSafeInteger(number) && number > 0
    ? number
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
    staleTasks: normalizeCount(row.stale_tasks),
    expiredLeaseTasks: normalizeCount(row.expired_lease_tasks),
    missingLeaseMetadataTasks: normalizeCount(row.missing_lease_metadata_tasks),
    staleHeartbeatTasks: normalizeCount(row.stale_heartbeat_tasks),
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

  const staleTasks = statuses.reduce(
    (sum, item) => sum + item.staleTasks,
    0
  );
  const expiredLeaseTasks = statuses.reduce(
    (sum, item) => sum + item.expiredLeaseTasks,
    0
  );
  const missingLeaseMetadataTasks = statuses.reduce(
    (sum, item) => sum + item.missingLeaseMetadataTasks,
    0
  );
  const staleHeartbeatTasks = statuses.reduce(
    (sum, item) => sum + item.staleHeartbeatTasks,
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
    staleTasks,
    expiredLeaseTasks,
    missingLeaseMetadataTasks,
    staleHeartbeatTasks,
    thresholds: {
      queuedHours: QUEUED_STALE_AFTER_HOURS,
      processingMinutes: PROCESSING_STALE_AFTER_MINUTES
    },
    statuses,
    latestCreatedAt: latestTimestamp("latestCreatedAt"),
    latestStartedAt: latestTimestamp("latestStartedAt"),
    latestCompletedAt: latestTimestamp("latestCompletedAt")
  };
}

export async function getAgentTaskHistory({
  db,
  limit = 20
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Agent task database is unavailable.");
  }

  const safeLimit = Number(limit);

  if (
    !Number.isSafeInteger(safeLimit) ||
    safeLimit < 1 ||
    safeLimit > TASK_HISTORY_MAX_LIMIT
  ) {
    throw new Error("Task history limit must be an integer from 1 to 50.");
  }

  let result;

  try {
    result = await db
      .prepare(TASK_HISTORY_SQL)
      .bind(safeLimit)
      .all();
  } catch {
    throw new Error("Agent task history query failed.");
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid agent task history result.");
  }

  return result.results.map(row => ({
    taskId: normalizeCount(row.id),
    projectId: normalizeOptionalId(row.project_id),
    characterId: normalizeOptionalId(row.character_id),
    contentId: normalizeOptionalId(row.content_id),
    agentId: normalizeSafeText(row.agent_id, 128),
    taskType: normalizeSafeText(row.task_type, 128),
    status: normalizeSafeText(row.status, 50),
    priority: normalizeCount(row.priority),
    attempts: normalizeCount(row.attempts),
    createdAt: normalizeTimestamp(row.created_at),
    startedAt: normalizeTimestamp(row.started_at),
    completedAt: normalizeTimestamp(row.completed_at)
  })).filter(task =>
    task.taskId > 0 &&
    task.agentId.length > 0 &&
    task.taskType.length > 0
  );
}

export async function getStaleAgentTaskDetails({ db } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Agent task database is unavailable.");
  }

  let result;

  try {
    result = await db
      .prepare(STALE_TASK_DETAILS_SQL)
      .all();
  } catch {
    throw new Error("Stale agent task details query failed.");
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid stale agent task query result.");
  }

  const items = result.results.map(row => ({
    taskId: normalizeCount(row.id),
    agentId: normalizeSafeText(row.agent_id, 128),
    taskType: normalizeSafeText(row.task_type, 128),
    status: normalizeSafeText(row.status, 50),
    createdAt: normalizeTimestamp(row.created_at),
    startedAt: normalizeTimestamp(row.started_at),
    attempts: normalizeCount(row.attempts),
    recoveryState: normalizeSafeText(row.recovery_state, 50),
    nextAttemptAt: normalizeTimestamp(row.next_attempt_at),
    leaseGeneration: normalizeCount(row.lease_generation),
    leaseExpiresAt: normalizeTimestamp(row.lease_expires_at),
    heartbeatAt: normalizeTimestamp(row.heartbeat_at),
    staleReason: normalizeSafeText(row.stale_reason, 50),
    staleSince: normalizeTimestamp(row.stale_since)
  })).filter(task =>
    task.taskId > 0 &&
    (task.status === "queued" || task.status === "processing") &&
    ["queued_age", "expired_lease", "missing_lease_metadata", "stale_heartbeat"].includes(task.staleReason)
  );
  const totalCount = result.results.length > 0
    ? normalizeCount(result.results[0].total_count ?? result.results.length)
    : 0;

  return {
    items,
    totalCount,
    returnedCount: items.length,
    hasMore: totalCount > items.length,
    limit: STALE_TASK_DETAILS_LIMIT
  };
}
