import {
  getPrioritizedAgentTaskQueue
} from "./agent-task-queue-store.js";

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

function readQueueLimit(url) {
  const values = url.searchParams.getAll("limit");

  if (values.length === 0) {
    return {
      valid: true,
      value: 20
    };
  }

  if (values.length !== 1 || !/^[0-9]+$/.test(values[0])) {
    return {
      valid: false
    };
  }

  const value = Number(values[0]);

  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 50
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

export async function handleAgentTaskQueueRoute(request, env) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/agent-tasks/queue") {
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

  const parsedLimit = readQueueLimit(url);

  if (!parsedLimit.valid) {
    return jsonResponse({
      error: "Queue limit must be an integer between 1 and 50."
    }, 400);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Agent task database is unavailable."
    }, 503);
  }

  try {
    const queue = await getPrioritizedAgentTaskQueue({
      db: env.DB,
      limit: parsedLimit.value
    });

    return jsonResponse({
      success: true,
      queue
    });
  } catch {
    return jsonResponse({
      error: "Prioritized agent task queue could not be loaded."
    }, 500);
  }
}