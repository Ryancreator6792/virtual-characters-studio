import { listAgents } from "./agent-registry.js";

const QUEUED_STALE_AFTER_HOURS = 24;
const PROCESSING_STALE_AFTER_MINUTES = 30;
const PERFORMANCE_RESULT_LIMIT = 100;

const OBSERVABILITY_SQL = `
  SELECT
    status,
    agent_role AS agent_id,
    COUNT(*) AS task_count,
    SUM(CASE WHEN attempts > 1 THEN 1 ELSE 0 END) AS retried_tasks,
    SUM(
      CASE
        WHEN status = 'processing'
          AND lease_expires_at IS NOT NULL
          AND datetime(lease_expires_at) > datetime('now')
        THEN 1
        ELSE 0
      END
    ) AS active_lease_count,
    SUM(
      CASE
        WHEN status = 'queued'
          AND datetime(created_at) <= datetime('now', '-${QUEUED_STALE_AFTER_HOURS} hours')
        THEN 1
        WHEN status = 'processing'
          AND (
            lease_expires_at IS NULL
            OR datetime(lease_expires_at) <= datetime('now')
            OR (
              heartbeat_at IS NULL
              OR datetime(heartbeat_at) <= datetime('now', '-${PROCESSING_STALE_AFTER_MINUTES} minutes')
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
          AND datetime(heartbeat_at) <= datetime('now', '-${PROCESSING_STALE_AFTER_MINUTES} minutes')
        THEN 1 ELSE 0
      END
    ) AS stale_heartbeat_tasks,
    MAX(created_at) AS latest_created_at,
    MAX(started_at) AS latest_started_at,
    MAX(completed_at) AS latest_completed_at,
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
      CASE
        WHEN status IN ('completed', 'failed')
          AND started_at IS NOT NULL
          AND completed_at IS NOT NULL
          AND julianday(completed_at) >= julianday(started_at)
        THEN (julianday(completed_at) - julianday(started_at)) * 86400
        ELSE 0
      END
    ) AS duration_total_seconds,
    SUM(
      CASE
        WHEN status IN ('completed', 'failed')
          AND started_at IS NOT NULL
          AND completed_at IS NOT NULL
          AND julianday(completed_at) >= julianday(started_at)
        THEN 1
        ELSE 0
      END
    ) AS duration_sample_count
  FROM agent_tasks
  GROUP BY status, agent_role
  ORDER BY task_count DESC, status ASC, agent_id ASC
`;

function count(value) {
  const number = Number(value ?? 0);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function text(value, maxLength = 128) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function timestamp(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function latest(values) {
  return values.filter(Boolean).sort().at(-1) ?? null;
}

function rate(numerator, denominator) {
  return denominator > 0
    ? Math.round((numerator / denominator) * 10000) / 100
    : null;
}

export async function getAgentTaskObservabilitySummary({ db } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Agent task database is unavailable.");
  }

  let result;
  try {
    result = await db.prepare(OBSERVABILITY_SQL).all();
  } catch {
    throw new Error("Agent task observability query failed.");
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error("Invalid agent task observability query result.");
  }

  const statusMap = new Map();
  const agentMap = new Map();
  let unattributedTasks = 0;

  for (const row of result.results) {
    const status = text(row.status, 50) || "unknown";
    const taskCount = count(row.task_count);
    const retriedTasks = count(row.retried_tasks);
    const staleTasks = count(row.stale_tasks);
    const statusItem = statusMap.get(status) ?? {
      status,
      taskCount: 0,
      retriedTasks: 0,
      staleTasks: 0,
      expiredLeaseTasks: 0,
      missingLeaseMetadataTasks: 0,
      staleHeartbeatTasks: 0,
      latestCreatedAt: null,
      latestStartedAt: null,
      latestCompletedAt: null
    };

    statusItem.taskCount += taskCount;
    statusItem.retriedTasks += retriedTasks;
    statusItem.staleTasks += staleTasks;
    statusItem.expiredLeaseTasks += count(row.expired_lease_tasks);
    statusItem.missingLeaseMetadataTasks += count(row.missing_lease_metadata_tasks);
    statusItem.staleHeartbeatTasks += count(row.stale_heartbeat_tasks);
    statusItem.latestCreatedAt = latest([
      statusItem.latestCreatedAt,
      timestamp(row.latest_created_at)
    ]);
    statusItem.latestStartedAt = latest([
      statusItem.latestStartedAt,
      timestamp(row.latest_started_at)
    ]);
    statusItem.latestCompletedAt = latest([
      statusItem.latestCompletedAt,
      timestamp(row.latest_completed_at)
    ]);
    statusMap.set(status, statusItem);

    const agentId = text(row.agent_id);
    if (!agentId) {
      unattributedTasks += taskCount;
      continue;
    }

    const agent = agentMap.get(agentId) ?? {
      agentId,
      totalTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      queuedTasks: 0,
      processingTasks: 0,
      activeLeaseCount: 0,
      retriedTasks: 0,
      staleTasks: 0,
      expiredLeaseTasks: 0,
      missingLeaseMetadataTasks: 0,
      staleHeartbeatTasks: 0,
      durationTotalSeconds: 0,
      durationSampleCount: 0,
      latestCreatedAt: null,
      latestCompletedAt: null
    };

    agent.totalTasks += taskCount;
    agent.completedTasks += count(row.completed_tasks);
    agent.failedTasks += count(row.failed_tasks);
    agent.queuedTasks += count(row.queued_tasks);
    agent.processingTasks += count(row.processing_tasks);
    agent.activeLeaseCount += count(row.active_lease_count);
    agent.retriedTasks += retriedTasks;
    agent.staleTasks += staleTasks;
    agent.expiredLeaseTasks += count(row.expired_lease_tasks);
    agent.missingLeaseMetadataTasks += count(row.missing_lease_metadata_tasks);
    agent.staleHeartbeatTasks += count(row.stale_heartbeat_tasks);
    agent.durationTotalSeconds += Number(row.duration_total_seconds ?? 0) || 0;
    agent.durationSampleCount += count(row.duration_sample_count);
    agent.latestCreatedAt = latest([
      agent.latestCreatedAt,
      timestamp(row.latest_created_at)
    ]);
    agent.latestCompletedAt = latest([
      agent.latestCompletedAt,
      timestamp(row.latest_completed_at)
    ]);
    agentMap.set(agentId, agent);
  }

  const statuses = [...statusMap.values()]
    .sort((a, b) =>
      b.taskCount - a.taskCount || a.status.localeCompare(b.status)
    );
  const taskSummary = {
    totalTasks: statuses.reduce((sum, item) => sum + item.taskCount, 0),
    unattributedTasks,
    retriedTasks: statuses.reduce((sum, item) => sum + item.retriedTasks, 0),
    staleTasks: statuses.reduce((sum, item) => sum + item.staleTasks, 0),
    expiredLeaseTasks: statuses.reduce((sum, item) => sum + item.expiredLeaseTasks, 0),
    missingLeaseMetadataTasks: statuses.reduce((sum, item) => sum + item.missingLeaseMetadataTasks, 0),
    staleHeartbeatTasks: statuses.reduce((sum, item) => sum + item.staleHeartbeatTasks, 0),
    thresholds: {
      queuedHours: QUEUED_STALE_AFTER_HOURS,
      processingMinutes: PROCESSING_STALE_AFTER_MINUTES
    },
    statuses,
    latestCreatedAt: latest(statuses.map(item => item.latestCreatedAt)),
    latestStartedAt: latest(statuses.map(item => item.latestStartedAt)),
    latestCompletedAt: latest(statuses.map(item => item.latestCompletedAt))
  };

  const allAgents = [...agentMap.values()]
    .sort((a, b) => b.totalTasks - a.totalTasks || a.agentId.localeCompare(b.agentId));

  const totals = allAgents.reduce((summary, agent) => {
    const resolvedTasks = agent.completedTasks + agent.failedTasks;
    for (const key of [
      "totalTasks", "completedTasks", "failedTasks", "queuedTasks",
      "processingTasks", "retriedTasks", "staleTasks"
    ]) summary[key] += agent[key];
    summary.resolvedTasks += resolvedTasks;
    return summary;
  }, {
    totalTasks: 0, completedTasks: 0, failedTasks: 0, queuedTasks: 0,
    processingTasks: 0, retriedTasks: 0, staleTasks: 0, resolvedTasks: 0
  });

  const agents = allAgents
    .slice(0, PERFORMANCE_RESULT_LIMIT)
    .map(agent => {
      const resolvedTasks = agent.completedTasks + agent.failedTasks;
      return {
        agentId: agent.agentId,
        totalTasks: agent.totalTasks,
        completedTasks: agent.completedTasks,
        failedTasks: agent.failedTasks,
        queuedTasks: agent.queuedTasks,
        processingTasks: agent.processingTasks,
        retriedTasks: agent.retriedTasks,
        staleTasks: agent.staleTasks,
        expiredLeaseTasks: agent.expiredLeaseTasks,
        missingLeaseMetadataTasks: agent.missingLeaseMetadataTasks,
        staleHeartbeatTasks: agent.staleHeartbeatTasks,
        resolvedTasks,
        successRate: rate(agent.completedTasks, resolvedTasks),
        failureRate: rate(agent.failedTasks, resolvedTasks),
        averageDurationSeconds: agent.durationSampleCount > 0
          ? Math.round(agent.durationTotalSeconds / agent.durationSampleCount)
          : null,
        latestCreatedAt: agent.latestCreatedAt,
        latestCompletedAt: agent.latestCompletedAt
      };
    });

  const registryAgents = listAgents();
  const enabledRegistryAgents = registryAgents.filter(agent => agent.enabled);
  const registryById = new Map(registryAgents.map(agent => [agent.id, agent]));
  const capacityAgents = enabledRegistryAgents.map(agent => {
    const activeLeases = count(agentMap.get(agent.id)?.activeLeaseCount);
    const maxConcurrentTasks = count(agent.maxConcurrentTasks);
    return {
      agentId: agent.id,
      maxConcurrentTasks,
      activeLeases,
      availableSlots: Math.max(0, maxConcurrentTasks - activeLeases),
      utilizationBasisPoints: maxConcurrentTasks > 0
        ? Math.round((activeLeases / maxConcurrentTasks) * 10000)
        : null,
      atCapacity: maxConcurrentTasks > 0 && activeLeases >= maxConcurrentTasks,
      capacityExceeded: maxConcurrentTasks > 0 && activeLeases > maxConcurrentTasks
    };
  });
  const unmanagedAgents = [...agentMap.values()]
    .filter(agent => !registryById.get(agent.agentId)?.enabled)
    .map(agent => ({
      agentId: agent.agentId,
      activeLeases: count(agent.activeLeaseCount),
      registryStatus: registryById.has(agent.agentId) ? "disabled" : "unregistered"
    }))
    .filter(agent => agent.activeLeases > 0)
    .sort((a, b) => a.agentId.localeCompare(b.agentId));
  const registeredActiveLeaseCount = capacityAgents.reduce(
    (sum, agent) => sum + agent.activeLeases, 0
  );
  const unmanagedActiveLeaseCount = unmanagedAgents.reduce(
    (sum, agent) => sum + agent.activeLeases, 0
  );

  const capacitySummary = {
    generatedAt: new Date().toISOString(),
    agentCount: capacityAgents.length,
    activeLeaseCount: registeredActiveLeaseCount + unmanagedActiveLeaseCount,
    registeredActiveLeaseCount,
    unmanagedActiveLeaseCount,
    unmanagedAgentCount: unmanagedAgents.length,
    configuredCapacity: capacityAgents.reduce((sum, agent) => sum + agent.maxConcurrentTasks, 0),
    atCapacityAgentCount: capacityAgents.filter(agent => agent.atCapacity).length,
    capacityExceededAgentCount: capacityAgents.filter(agent => agent.capacityExceeded).length,
    agents: capacityAgents,
    unmanagedAgents
  };

  return {
    taskSummary,
    capacitySummary,
    performanceSummary: {
      generatedAt: new Date().toISOString(),
      agentCount: allAgents.length,
      returnedAgentCount: agents.length,
      thresholds: {
        queuedHours: QUEUED_STALE_AFTER_HOURS,
        processingMinutes: PROCESSING_STALE_AFTER_MINUTES
      },
      totals: {
        ...totals,
        successRate: rate(totals.completedTasks, totals.resolvedTasks),
        failureRate: rate(totals.failedTasks, totals.resolvedTasks)
      },
      agents
    }
  };
}
