
import { createObserverReport } from "./observer-report.js";
import { getAgentTaskSummary } from "./agent-task-store.js";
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
    registryInspection.status === "degraded"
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
