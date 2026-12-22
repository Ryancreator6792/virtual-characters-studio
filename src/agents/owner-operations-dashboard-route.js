import { runObserverChecks } from "./observer-checks.js";
import { getPrioritizedAgentTaskQueue } from "./agent-task-queue-store.js";
import { getAIBudgetReport } from "../ai/budget-report.js";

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
    request.headers.get("Authorization") === "Bearer " + token
  );
}

async function readSection(loader) {
  try {
    return {
      status: "available",
      data: await loader()
    };
  } catch {
    return {
      status: "unavailable",
      data: null
    };
  }
}

export async function handleOwnerOperationsDashboardRoute(
  request,
  env
) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/admin/owner-operations") {
    return null;
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Operations database is unavailable."
    }, 503);
  }

  const [observer, queue, budget] = await Promise.all([
    readSection(() => runObserverChecks({ env })),
    readSection(() => getPrioritizedAgentTaskQueue({
      db: env.DB,
      limit: 20
    })),
    readSection(() => getAIBudgetReport({
      db: env.DB
    }))
  ]);

  return jsonResponse({
    success: true,
    generatedAt: new Date().toISOString(),
    sections: {
      observer,
      queue,
      budget
    },
    safety: {
      readOnly: true,
      databaseWrites: false,
      taskExecution: false,
      aiCalls: false,
      paidServices: false,
      budgetChanges: false
    }
  });
}
