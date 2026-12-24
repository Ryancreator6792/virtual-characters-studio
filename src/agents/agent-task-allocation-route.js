
import {
  getPrioritizedAgentTaskQueue
} from "./agent-task-queue-store.js";

import {
  planAgentTaskAllocations,
  getTaskAllocationRules
} from "./agent-task-allocation-policy.js";

import {
  evaluateAgentTaskAllocationReadiness
} from "./agent-task-allocation-readiness.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.ADMIN_API_TOKEN;

  return Boolean(
    token &&
    request.headers.get("Authorization") === `Bearer ${token}`
  );
}

function readLimit(url) {
  const values = url.searchParams.getAll("limit");

  if (values.length === 0) {
    return {
      valid: true,
      value: DEFAULT_LIMIT
    };
  }

  if (
    values.length !== 1 ||
    !/^[0-9]+$/.test(values[0])
  ) {
    return {
      valid: false
    };
  }

  const value = Number(values[0]);

  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_LIMIT
  ) {
    return {
      valid: false
    };
  }

  return {
    valid: true,
    value
  };
}

export async function handleAgentTaskAllocationRoute(
  request,
  env
) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/agent-tasks/allocation-plan") {
    return null;
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  const parsedLimit = readLimit(url);

  if (!parsedLimit.valid) {
    return jsonResponse({
      error: "Allocation limit must be an integer between 1 and 50."
    }, 400);
  }

  if (
    !env?.DB ||
    typeof env.DB.prepare !== "function"
  ) {
    return jsonResponse({
      error: "Agent task database is unavailable."
    }, 503);
  }

  try {
    const queue = await getPrioritizedAgentTaskQueue({
      db: env.DB,
      limit: parsedLimit.value
    });

    const allocationPlan = planAgentTaskAllocations({
      tasks: queue.tasks
    });

    const allocationReadiness =
      evaluateAgentTaskAllocationReadiness({
        decisions: allocationPlan.decisions
      });

    return jsonResponse({
      success: true,
      generatedAt: allocationPlan.generatedAt,

      source: {
        type: "prioritized_agent_task_queue",
        limit: queue.limit,
        totalQueuedTasks: queue.totalQueuedTasks,
        unattributedQueuedTasks: queue.unattributedQueuedTasks,
        queuedTasksWithNonemptyRole: queue.queuedTasksWithNonemptyRole,
        returnedTasks: queue.returnedTasks
      },

      allocationPlan,

      allocationReadiness,

      supportedRules: getTaskAllocationRules(),

      safety: {
        readOnly: true,
        automaticAssignment: false,
        automaticExecution: false,
        automaticPriorityChanges: false,
        paidAiEnabled: false,
        externalAiCallsEnabled: false,
        ownerApprovalRequiredForRestrictedTasks: true
      }
    });
  } catch {
    return jsonResponse({
      error: "Agent task allocation plan could not be generated."
    }, 500);
  }
}
