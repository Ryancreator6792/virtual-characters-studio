
import { createObserverReport } from "./observer-report.js";
import {
  getAgentTaskObservabilitySummary
} from "./agent-task-observability-store.js";
import {
  getStaleAgentTaskDetails
} from "./agent-task-store.js";
import {
  evaluateAgentPerformance
} from "./agent-performance-evaluator.js";
import {
  AGENT_REGISTRY_VERSION,
  listAgents
} from "./agent-registry.js";

function inspectAgentRegistry() {
  const agents = listAgents();

  if (!Array.isArray(agents) || agents.length === 0) {
    return {
      status: "degraded",
      description: "The agent registry is empty or unavailable."
    };
  }

  const ids = agents.map(agent => agent.id);
  const uniqueIds = new Set(ids);

  const invalidAgents = agents.filter(agent =>
    !agent ||
    typeof agent.id !== "string" ||
    !agent.id.trim() ||
    typeof agent.name !== "string" ||
    !agent.name.trim() ||
    typeof agent.enabled !== "boolean" ||
    !Array.isArray(agent.capabilities) ||
    !Array.isArray(agent.allowedTools) ||
    !Array.isArray(agent.permissions) ||
    !Array.isArray(agent.approvalRequiredFor) ||
    !Number.isSafeInteger(agent.maxRetries) ||
    agent.maxRetries < 0 ||
    typeof agent.autonomy !== "string"
  );

  const observer = agents.find(
    agent => agent.id === "system_observer"
  );

  const observerPolicyValid = Boolean(
    observer &&
    observer.enabled === true &&
    observer.autonomy === "read_only" &&
    observer.allowedTools.includes("agent_registry_read") &&
    observer.permissions.includes("read_agent_registry") &&
    observer.approvalRequiredFor.includes("deploy_code") &&
    observer.approvalRequiredFor.includes("change_secrets") &&
    observer.approvalRequiredFor.includes("spend_money") &&
    observer.approvalRequiredFor.includes("publish")
  );

  if (
    uniqueIds.size !== agents.length ||
    invalidAgents.length > 0 ||
    !observerPolicyValid
  ) {
    return {
      status: "degraded",
      description:
        "The agent registry contains invalid configuration, duplicate identifiers, or an unsafe observer policy."
    };
  }

  return {
    status: "healthy",
    description:
      `Agent registry version ${AGENT_REGISTRY_VERSION} passed structural and observer-policy checks.`
  };
}

function buildAgentOverview() {
  const agents = listAgents();

  const autonomyCounts = {};

  for (const agent of agents) {
    const autonomy = agent.autonomy || "unknown";

    autonomyCounts[autonomy] =
      (autonomyCounts[autonomy] || 0) + 1;
  }

  return {
    total: agents.length,
    enabled: agents.filter(agent => agent.enabled).length,
    disabled: agents.filter(agent => !agent.enabled).length,
    autonomyCounts,
    agents: agents.map(agent => ({
      id: agent.id,
      name: agent.name,
      department: agent.department,
      autonomy: agent.autonomy,
      enabled: agent.enabled,
      capabilityCount: agent.capabilities.length
    }))
  };
}

function buildTaskQueueOverview(taskSummary, staleTaskDetailReport = {}) {
  const staleTaskDetails = Array.isArray(staleTaskDetailReport?.items)
    ? staleTaskDetailReport.items
    : [];
  const statuses = Array.isArray(taskSummary?.statuses)
    ? taskSummary.statuses
    : [];

  return {
    summaryAvailable: taskSummary !== null && typeof taskSummary === "object",
    totalTasks: Number(taskSummary?.totalTasks || 0),
    unattributedTasks: Number(taskSummary?.unattributedTasks || 0),
    retriedTasks: Number(taskSummary?.retriedTasks || 0),
    staleTasks: Number(taskSummary?.staleTasks || 0),
    staleTaskDetails,
    staleTaskDetailsCoverage: {
      totalCount: Number(staleTaskDetailReport?.totalCount || 0),
      returnedCount: Number(staleTaskDetailReport?.returnedCount || 0),
      hasMore: staleTaskDetailReport?.hasMore === true,
      limit: Number(staleTaskDetailReport?.limit || 50)
    },
    thresholds: {
      queuedHours: Number(
        taskSummary?.thresholds?.queuedHours || 24
      ),
      processingMinutes: Number(
        taskSummary?.thresholds?.processingMinutes || 30
      )
    },
    byStatus: statuses.map(item => ({
      status: item.status,
      taskCount: item.taskCount,
      retriedTasks: item.retriedTasks,
      staleTasks: Number(item.staleTasks || 0),
      latestCreatedAt: item.latestCreatedAt,
      latestStartedAt: item.latestStartedAt,
      latestCompletedAt: item.latestCompletedAt
    })),
    latestCreatedAt: taskSummary?.latestCreatedAt ?? null,
    latestStartedAt: taskSummary?.latestStartedAt ?? null,
    latestCompletedAt: taskSummary?.latestCompletedAt ?? null
  };
}

function buildRetryDescription(taskSummary) {
  const retriedTasks = Number(taskSummary?.retriedTasks || 0);

  const breakdown = (taskSummary?.statuses || [])
    .filter(item => Number(item.retriedTasks || 0) > 0)
    .map(item =>
      `${item.status}: ${Number(item.retriedTasks)}`
    );

  const statusDetails = breakdown.length > 0
    ? ` Status breakdown: ${breakdown.join(", ")}.`
    : "";

  return (
    `${retriedTasks} agent task(s) required more than one execution attempt.` +
    statusDetails +
    " No automatic retry or task modification was performed."
  );
}

function buildStaleTaskDescription(taskSummary) {
  const staleTasks = Number(taskSummary?.staleTasks || 0);

  const breakdown = (taskSummary?.statuses || [])
    .filter(item => Number(item.staleTasks || 0) > 0)
    .map(item =>
      `${item.status}: ${Number(item.staleTasks)}`
    );

  const statusDetails = breakdown.length > 0
    ? ` Status breakdown: ${breakdown.join(", ")}.`
    : "";

  const queuedHours = Number(
    taskSummary?.thresholds?.queuedHours || 24
  );

  const processingMinutes = Number(
    taskSummary?.thresholds?.processingMinutes || 30
  );

  return (
    `${staleTasks} agent task(s) exceeded the configured waiting or processing threshold.` +
    statusDetails +
    ` Queued threshold: ${queuedHours} hours; processing threshold: ${processingMinutes} minutes.` +
    " The observer did not modify, stop, or restart any task. Human inspection is recommended."
  );
}

export async function runObserverChecks({ env } = {}) {
  const generatedAt = new Date().toISOString();
  const checks = [];
  const findings = [];

  checks.push({
    name: "Worker runtime",
    status: "healthy",
    checkedAt: generatedAt
  });

  let databaseHealthy = false;

  try {
    if (
      env?.DB &&
      typeof env.DB.prepare === "function"
    ) {
      const result = await env.DB
        .prepare("SELECT 1 AS ok")
        .first();

      databaseHealthy = Number(result?.ok) === 1;
    }
  } catch {
    databaseHealthy = false;
  }

  checks.push({
    name: "D1 database connectivity",
    status: databaseHealthy ? "healthy" : "unhealthy",
    checkedAt: generatedAt
  });

  if (!databaseHealthy) {
    findings.push({
      severity: "critical",
      source: "database",
      title: "Database connectivity check failed",
      description:
        "The observer could not confirm a successful read-only D1 query.",
      detectedAt: generatedAt
    });
  }

  let taskQueueStatus = "unknown";
  let taskSummary = null;
  let staleTaskDetails = {
    items: [],
    totalCount: 0,
    returnedCount: 0,
    hasMore: false,
    limit: 50
  };
  let performanceSummary = null;
  let performanceStatus = "unknown";
  let agentEvaluation = null;
  let evaluationStatus = "unknown";

  if (databaseHealthy) {
    try {
      const observability = await getAgentTaskObservabilitySummary({
        db: env.DB
      });
      taskSummary = observability.taskSummary;
      performanceSummary = observability.performanceSummary;

      const failedTasks = taskSummary.statuses
        .filter(item => item.status === "failed")
        .reduce((sum, item) => sum + item.taskCount, 0);

      const staleTasks = Number(taskSummary.staleTasks || 0);
      const unattributedTasks = Number(taskSummary.unattributedTasks || 0);
      const recognizedTaskStatuses = new Set([
        "queued",
        "processing",
        "completed",
        "failed"
      ]);
      const unrecognizedTaskCount = taskSummary.statuses
        .filter(item => !recognizedTaskStatuses.has(
          String(item.status)
        ))
        .reduce((sum, item) => sum + Number(item.taskCount || 0), 0);

      taskQueueStatus =
        failedTasks > 0 || staleTasks > 0 || unrecognizedTaskCount > 0 || unattributedTasks > 0
          ? "degraded"
          : "healthy";

      if (unattributedTasks > 0) {
        findings.push({
          severity: "warning",
          source: "agent_tasks_unattributed",
          title: "Agent tasks are missing an agent role",
          description:
            `The task queue contains ${unattributedTasks} task(s) without a usable agent role. They are included in queue totals but excluded from per-agent performance metrics. Human inspection is required; no task was modified or retried.`,
          detectedAt: generatedAt,
          requiresHumanReview: true
        });
      }

      if (unrecognizedTaskCount > 0) {
        findings.push({
          severity: "warning",
          source: "agent_tasks_unknown_status",
          title: "Unrecognized agent task statuses detected",
          description:
            `The task queue contains ${unrecognizedTaskCount} task(s) with an unrecognized status. Human inspection is required; no task was modified or retried.`,
          detectedAt: generatedAt,
          requiresHumanReview: true
        });
      }

      if (failedTasks > 0) {
        findings.push({
          severity: "warning",
          source: "agent_tasks",
          title: "Failed agent tasks detected",
          description:
            `The task queue contains ${failedTasks} failed task(s). No automatic retry or modification was performed.`,
          detectedAt: generatedAt
        });
      }

      const retriedTasks = Number(taskSummary.retriedTasks || 0);

      if (retriedTasks > 0) {
        findings.push({
          severity: "info",
          source: "agent_task_retries",
          title: "Agent task retries detected",
          description: buildRetryDescription(taskSummary),
          detectedAt: generatedAt,
          requiresHumanReview: false
        });
      }

      if (staleTasks > 0) {
        findings.push({
          severity: "warning",
          source: "agent_task_stale_tasks",
          title: "Stale agent tasks detected",
          description: buildStaleTaskDescription(taskSummary),
          detectedAt: generatedAt,
          requiresHumanReview: true
        });

        try {
          staleTaskDetails = await getStaleAgentTaskDetails({
            db: env.DB
          });

          if (staleTaskDetails.hasMore) {
            findings.push({
              severity: "info",
              source: "agent_task_details_coverage",
              title: "Stale task detail list is bounded",
              description:
                String(staleTaskDetails.returnedCount) + " of " +
                String(staleTaskDetails.totalCount) +
                " stale task detail record(s) are included; the detail limit is " +
                String(staleTaskDetails.limit) +
                ". The aggregate stale task count remains complete.",
              detectedAt: generatedAt,
              requiresHumanReview: false
            });
          }
        } catch {
          findings.push({
            severity: "warning",
            source: "agent_task_details",
            title: "Stale task details unavailable",
            description:
              "The observer detected stale tasks but could not retrieve their safe detail records. The task summary remains available. No task data was changed.",
            detectedAt: generatedAt,
            requiresHumanReview: true
          });
        }
      }
    } catch {
      taskQueueStatus = "degraded";
      performanceStatus = "degraded";

      findings.push({
        severity: "warning",
        source: "agent_tasks",
        title: "Agent task queue inspection failed",
        description:
          "The observer could not read the consolidated task observability summary. No task data was changed.",
        detectedAt: generatedAt
      });

      findings.push({
        severity: "warning",
        source: "agent_performance",
        title: "Agent performance metrics unavailable",
        description:
          "The shared task observability query failed, so performance metrics are unavailable. No task data was changed.",
        detectedAt: generatedAt,
        requiresHumanReview: false
      });
    }
  }

  if (databaseHealthy && taskSummary !== null && performanceSummary !== null) {
    performanceStatus = "healthy";
  }

  if (performanceSummary !== null) {
    try {
      agentEvaluation = evaluateAgentPerformance(
        performanceSummary
      );

      evaluationStatus = "healthy";

      if (agentEvaluation.summary.notEvaluatedAgents > 0) {
        findings.push({
          severity: "info",
          source: "agent_performance_coverage",
          title: "Agent performance evaluation coverage is bounded",
          description:
            String(agentEvaluation.summary.notEvaluatedAgents) +
            " of " + String(agentEvaluation.summary.totalAgents) +
            " agent(s) were not evaluated because the detailed evaluation set is capped at " +
            String(agentEvaluation.summary.returnedAgentCount) +
            ". Aggregate task totals remain complete; omitted agents are not ranked.",
          detectedAt: generatedAt,
          requiresHumanReview: false
        });
      }

      if (agentEvaluation.summary.agentsNeedingReview > 0) {
        findings.push({
          severity: "warning",
          source: "agent_performance_evaluation",
          title: "Agents require performance review",
          description:
            `${agentEvaluation.summary.agentsNeedingReview} agent(s) were flagged by the performance evaluation policy. Rankings are informational only; no agent settings or permissions were changed.`,
          detectedAt: generatedAt,
          requiresHumanReview: true
        });
      }
    } catch {
      evaluationStatus = "degraded";

      findings.push({
        severity: "warning",
        source: "agent_performance_evaluation",
        title: "Agent performance evaluation unavailable",
        description:
          "Performance metrics were retrieved, but the ranking evaluator could not process them. No agent settings or permissions were changed.",
        detectedAt: generatedAt,
        requiresHumanReview: false
      });
    }
  }

  checks.push({
    name: "Agent task queue",
    status: taskQueueStatus,
    checkedAt: generatedAt
  });

  const registryInspection = inspectAgentRegistry();

  checks.push({
    name: "Agent registry",
    status: registryInspection.status,
    checkedAt: generatedAt
  });

  if (registryInspection.status !== "healthy") {
    findings.push({
      severity: "warning",
      source: "agent_registry",
      title: "Agent registry inspection detected a problem",
      description: registryInspection.description,
      detectedAt: generatedAt
    });
  }

  const aiAvailable = Boolean(
    env?.AI &&
    typeof env.AI.run === "function"
  );

  checks.push({
    name: "Cloudflare AI binding",
    status: aiAvailable ? "healthy" : "degraded",
    checkedAt: generatedAt
  });

  if (!aiAvailable) {
    findings.push({
      severity: "warning",
      source: "cloudflare_ai",
      title: "AI binding is unavailable",
      description:
        "The Cloudflare AI binding is missing or does not expose the expected run method.",
      detectedAt: generatedAt
    });
  }

  let systemStatus = "healthy";

  if (!databaseHealthy) {
    systemStatus = "unhealthy";
  } else if (
    !aiAvailable ||
    taskQueueStatus === "degraded" ||
    registryInspection.status === "degraded" ||
    performanceStatus === "degraded" ||
    evaluationStatus === "degraded"
  ) {
    systemStatus = "degraded";
  }

  const report = createObserverReport({
    systemStatus,
    generatedAt,
    checks,
    findings
  });

  report.operations = {
    agentRegistry: buildAgentOverview(),
    taskQueue: buildTaskQueueOverview(
      taskSummary,
      staleTaskDetails
    ),
    agentPerformance: performanceSummary,
    agentEvaluation
  };

  return report;
}
