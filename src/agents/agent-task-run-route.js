
import {
  runAgentTask
} from "./agent-task-runner.js";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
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

async function readBody(request) {
  const raw = await request.text();

  if (!raw || raw.length > 60000) {
    return null;
  }

  try {
    const body = JSON.parse(raw);

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return null;
    }

    return body;
  } catch {
    return null;
  }
}

export async function handleAgentTaskRunRoute(request, env) {
  const url = new URL(request.url);

  const match = url.pathname.match(
    /^\/api\/agent-tasks\/([1-9][0-9]*)\/run$/
  );

  if (!match) {
    return null;
  }

  if (request.method !== "POST") {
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
      error: "Agent task database is unavailable."
    }, 503);
  }

  const taskId = Number(match[1]);

  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return jsonResponse({
      error: "Invalid task ID."
    }, 400);
  }

  const body = await readBody(request);

  if (!body) {
    return jsonResponse({
      error: "Invalid request body."
    }, 400);
  }

  if (
    typeof body.agentId !== "string" ||
    !body.agentId.trim()
  ) {
    return jsonResponse({
      error: "agentId is required."
    }, 400);
  }

  try {
    const result = await runAgentTask({
      db: env.DB,
      env,
      taskId,
      agentId: body.agentId
    });

    if (result.reason === "task_not_found") {
      return jsonResponse({
        success: false,
        ...result
      }, 404);
    }

    if (!result.executed) {
      return jsonResponse({
        success: false,
        ...result
      }, 409);
    }

    return jsonResponse({
      success: true,
      ...result
    });
  } catch (error) {
    const expectedErrors = [
      "A valid D1 database is required.",
      "A valid agentId is required.",
      "Agent is unavailable.",
      "taskId must be a positive integer."
    ];

    if (expectedErrors.includes(error.message)) {
      return jsonResponse({
        error: error.message
      }, 400);
    }

    return jsonResponse({
      error: "Agent task execution could not be completed."
    }, 500);
  }
}
