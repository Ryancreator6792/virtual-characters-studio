
import {
  createAgentTask,
  getAgentTask
} from "./agent-task-engine.js";

import {
  getAgentTaskSummary
} from "./agent-task-store.js";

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

async function readJsonBody(request) {
  const text = await request.text();

  if (!text || text.length > 60000) {
    throw new Error("Invalid or oversized request body.");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Request body must contain valid JSON.");
  }
}

export async function handleAgentTaskRoute(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (
    path !== "/api/agent-tasks" &&
    !/^\/api\/agent-tasks\/[1-9][0-9]*$/.test(path)
  ) {
    return null;
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Agent task database is unavailable."
    }, 503);
  }

  if (path === "/api/agent-tasks") {
    if (request.method === "GET") {
      try {
        const summary = await getAgentTaskSummary({
          db: env.DB
        });

        return jsonResponse({
          success: true,
          summary
        });
      } catch {
        return jsonResponse({
          error: "Agent task summary could not be loaded."
        }, 500);
      }
    }

    if (request.method === "POST") {
      let body;

      try {
        body = await readJsonBody(request);
      } catch (error) {
        return jsonResponse({
          error: error.message
        }, 400);
      }

      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
      ) {
        return jsonResponse({
          error: "Request body must be a JSON object."
        }, 400);
      }

      try {
        const result = await createAgentTask({
          db: env.DB,
          creatorAgentId: "production_manager",
          agentId: body.agentId,
          taskType: body.taskType,
          inputData: body.inputData,
          projectId: body.projectId ?? null,
          characterId: body.characterId ?? null,
          contentId: body.contentId ?? null,
          priority: body.priority ?? 5
        });

        return jsonResponse({
          success: true,
          ...result
        }, 201);
      } catch (error) {
        const message = error.message === "Agent task creation failed."
          ? "Agent task could not be created."
          : error.message;

        const status = error.message === "Agent task creation failed."
          ? 500
          : 400;

        return jsonResponse({
          error: message
        }, status);
      }
    }

    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  const taskId = Number(path.split("/").pop());

  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return jsonResponse({
      error: "Invalid task ID."
    }, 400);
  }

  try {
    const task = await getAgentTask({
      db: env.DB,
      taskId
    });

    if (!task) {
      return jsonResponse({
        error: "Agent task not found."
      }, 404);
    }

    return jsonResponse({
      success: true,
      task
    });
  } catch {
    return jsonResponse({
      error: "Agent task could not be loaded."
    }, 500);
  }
}
