
import {
  createAgentTask,
  getAgentTask,
  claimAgentTask,
  completeAgentTask,
  failAgentTask
} from "./agent-task-engine.js";

import {
  getAgentTaskSummary,
  getAgentTaskHistory
} from "./agent-task-store.js";

import { handleSubtitleExportRoute } from "./subtitle-export-route.js";
import { createAtomicIdempotentRootAgentTask } from "./agent-task-root-create-store.js";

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

function isJsonObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

async function readActionBody(request) {
  let body;

  try {
    body = await readJsonBody(request);
  } catch {
    return {
      error: jsonResponse({
        error: "Invalid request body."
      }, 400)
    };
  }

  if (!isJsonObject(body)) {
    return {
      error: jsonResponse({
        error: "Request body must be a JSON object."
      }, 400)
    };
  }

  return { body };
}

export async function handleAgentTaskRoute(request, env) {
  const subtitleExportResponse =
    await handleSubtitleExportRoute(request, env);

  if (subtitleExportResponse) {
    return subtitleExportResponse;
  }

  const url = new URL(request.url);
  const path = url.pathname;

  const collectionPath = path === "/api/agent-tasks";
  const historyPath = path === "/api/agent-tasks/history";

  const taskMatch = path.match(
    /^\/api\/agent-tasks\/([1-9][0-9]*)(?:\/(claim|complete|fail))?$/
  );

  if (!collectionPath && !historyPath && !taskMatch) {
    return null;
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

  if (historyPath) {
    if (request.method !== "GET") {
      return jsonResponse({
        error: "Method not allowed."
      }, 405);
    }

    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit === null ? 20 : Number(rawLimit);

    if (
      (rawLimit !== null && !/^[1-9][0-9]*$/.test(rawLimit)) ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 50
    ) {
      return jsonResponse({
        error: "Limit must be an integer from 1 to 50."
      }, 400);
    }

    try {
      const tasks = await getAgentTaskHistory({
        db: env.DB,
        limit
      });

      return jsonResponse({
        success: true,
        totalTasks: tasks.length,
        limit,
        tasks,
        safety: {
          readOnly: true,
          taskExecutionEnabled: false,
          aiCallsEnabled: false,
          paidServicesEnabled: false
        }
      });
    } catch {
      return jsonResponse({
        error: "Agent task history could not be loaded."
      }, 500);
    }
  }

  if (collectionPath) {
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
      const durableMode = env?.DURABLE_AGENT_EXECUTOR_ENABLED === "true";
      const atomicRootCreateEnabled = env?.DURABLE_AGENT_ROOT_CREATE_ENABLED === "true";

      if (durableMode && !atomicRootCreateEnabled) {
        return jsonResponse({
          error: "Root task creation is not available until the durable idempotent outbox path is enabled.",
          reason: "durable_mode_root_task_creation_not_ready"
        }, 409);
      }

      const parsed = await readActionBody(request);
      if (parsed.error) return parsed.error;
      const body = parsed.body;

      if (durableMode) {
        const idempotencyKey = request.headers.get("Idempotency-Key");
        if (!idempotencyKey || !idempotencyKey.trim() || idempotencyKey.length > 256) {
          return jsonResponse({
            error: "A valid Idempotency-Key header is required in durable mode.",
            reason: "idempotency_key_required"
          }, 400);
        }

        try {
          const result = await createAtomicIdempotentRootAgentTask({
            db: env.DB,
            creatorAgentId: "production_manager",
            agentId: body.agentId,
            taskType: body.taskType,
            inputData: body.inputData,
            projectId: body.projectId ?? null,
            characterId: body.characterId ?? null,
            contentId: body.contentId ?? null,
            priority: body.priority ?? 5,
            idempotencyScope: "owner-admin-api-v1",
            idempotencyKey
          });
          return jsonResponse({ success: true, ...result }, result.created ? 201 : 200);
        } catch (error) {
          if (/Idempotency key conflict|identity conflicts/.test(error.message)) {
            return jsonResponse({ error: error.message, reason: "idempotency_conflict" }, 409);
          }
          const validationErrors = [
            "creatorAgentId is required.", "agentId is required.", "idempotencyScope is required.",
            "idempotencyKey is required.", "taskType is required.", "inputData must be a JSON object.",
            "inputData must be JSON serializable.", "inputData exceeds the maximum size.",
            "priority must be an integer from 1 to 10.", "projectId must be a positive integer or null.",
            "characterId must be a positive integer or null.", "contentId must be a positive integer or null.",
            "Task creator agent is unavailable.", "Task creator does not have permission.",
            "Assigned agent is unavailable.", "Task type is not enabled for durable execution."
          ];
          if (validationErrors.includes(error.message) || /exceeds the maximum length/.test(error.message) || /^request\./.test(error.message) || /^Task type requires agent /.test(error.message)) {
            return jsonResponse({ error: error.message }, 400);
          }
          return jsonResponse({ error: "Atomic agent task creation could not be completed." }, 500);
        }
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

        return jsonResponse({ success: true, ...result }, 201);
      } catch (error) {
        const message = error.message === "Agent task creation failed."
          ? "Agent task could not be created."
          : error.message;
        const status = error.message === "Agent task creation failed." ? 500 : 400;
        return jsonResponse({ error: message }, status);
      }
    }

    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  const taskId = Number(taskMatch[1]);
  const action = taskMatch[2] ?? null;

  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return jsonResponse({
      error: "Invalid task ID."
    }, 400);
  }

  if (!action) {
    if (request.method !== "GET") {
      return jsonResponse({
        error: "Method not allowed."
      }, 405);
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

  if (request.method !== "POST") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  // Durable execution owns task state transitions while explicitly enabled.
  // Never allow the legacy, unfenced claim/complete/fail endpoints to bypass it.
  if (env?.DURABLE_AGENT_EXECUTOR_ENABLED === "true") {
    return jsonResponse({
      error: "Legacy task mutation is disabled while durable execution mode is enabled.",
      reason: "durable_mode_legacy_mutation_disabled"
    }, 409);
  }

  const parsed = await readActionBody(request);

  if (parsed.error) return parsed.error;

  const body = parsed.body;

  if (typeof body.agentId !== "string" || !body.agentId.trim()) {
    return jsonResponse({
      error: "agentId is required."
    }, 400);
  }

  try {
    if (action === "claim") {
      const result = await claimAgentTask({
        db: env.DB,
        taskId,
        agentId: body.agentId
      });

      if (!result.claimed) {
        return jsonResponse({
          success: false,
          ...result
        }, 409);
      }

      return jsonResponse({
        success: true,
        ...result
      });
    }

    if (action === "complete") {
      const result = await completeAgentTask({
        db: env.DB,
        taskId,
        agentId: body.agentId,
        outputData: body.outputData
      });

      return jsonResponse({
        success: true,
        ...result
      });
    }

    if (action === "fail") {
      const result = await failAgentTask({
        db: env.DB,
        taskId,
        agentId: body.agentId,
        errorMessage: body.errorMessage
      });

      return jsonResponse({
        success: true,
        ...result
      });
    }

    return jsonResponse({
      error: "Unsupported task action."
    }, 400);
  } catch (error) {
    const expectedError = [
      "taskId must be a positive integer.",
      "agentId is required.",
      "Agent is unavailable.",
      "outputData must be a JSON object.",
      "outputData must be JSON serializable.",
      "outputData exceeds the maximum size.",
      "errorMessage is required.",
      "errorMessage exceeds the maximum length.",
      "Task cannot be completed by this agent.",
      "Task cannot be failed by this agent."
    ];

    if (expectedError.includes(error.message)) {
      return jsonResponse({
        error: error.message
      }, 400);
    }

    return jsonResponse({
      error: "Agent task action could not be completed."
    }, 500);
  }
}
