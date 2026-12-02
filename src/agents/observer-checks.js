
import { createObserverReport } from "./observer-report.js";
import { getAgentTaskSummary } from "./agent-task-store.js";

export async function runObserverChecks({ env } = {}) {
  const generatedAt = new Date().toISOString();
  const checks = [];
  const findings = [];

  // Confirms that the observer handler is executing.
  // This is not an independent external uptime probe.
  checks.push({
    name: "Worker runtime",
    status: "healthy",
    checkedAt: generatedAt
  });

  // Read-only D1 connectivity check.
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

  // Read-only summary of the agent task queue.
  // No task is created, updated, executed, or deleted.
  let taskQueueStatus = "unknown";

  if (databaseHealthy) {
    try {
      const taskSummary = await getAgentTaskSummary({
        db: env.DB
      });

      const failedTasks = taskSummary.statuses
        .filter(item => item.status.toLowerCase() === "failed")
        .reduce((sum, item) => sum + item.taskCount, 0);

      taskQueueStatus = failedTasks > 0
        ? "degraded"
        : "healthy";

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
    } catch {
      taskQueueStatus = "degraded";

      findings.push({
        severity: "warning",
        source: "agent_tasks",
        title: "Agent task queue inspection failed",
        description:
          "The observer could not read the task summary. No task data was changed.",
        detectedAt: generatedAt
      });
    }
  }

  checks.push({
    name: "Agent task queue",
    status: taskQueueStatus,
    checkedAt: generatedAt
  });

  // Binding presence only; no AI model invocation.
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
    taskQueueStatus === "degraded"
  ) {
    systemStatus = "degraded";
  }

  return createObserverReport({
    systemStatus,
    generatedAt,
    checks,
    findings
  });
}
