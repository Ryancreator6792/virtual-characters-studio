
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTask
} from "../src/agents/agent-task-engine.js";

import {
  handleAgentTaskRunRoute
} from "../src/agents/agent-task-run-route.js";

const TOKEN = "test-admin-token";

function request(path, method = "POST", body, token = TOKEN) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers,
    body: body === undefined
      ? undefined
      : typeof body === "string"
        ? body
        : JSON.stringify(body)
  });
}

function createDatabase() {
  const rows = new Map();
  let nextId = 1;

  const DB = {
    prepare(sql) {
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async run() {
          const normalized = sql.replace(/\s+/g, " ").trim();

          if (normalized.includes("INSERT INTO agent_tasks")) {
            const [
              projectId,
              characterId,
              contentId,
              agentId,
              taskType,
              inputData,
              priority
            ] = values;

            const id = nextId++;

            rows.set(id, {
              id,
              project_id: projectId,
              character_id: characterId,
              content_id: contentId,
              agent_role: agentId,
              task_type: taskType,
              input_data: inputData,
              output_data: null,
              status: "queued",
              priority,
              attempts: 0,
              error_message: null,
              created_at: "2026-12-03 00:00:00",
              started_at: null,
              completed_at: null
            });

            return {
              meta: {
                last_row_id: id,
                changes: 1
              }
            };
          }

          if (normalized.includes("SET status = 'processing'")) {
            const [id, agentId, maxAttempts] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "queued" ||
              row.attempts >= maxAttempts
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "processing";
            row.attempts += 1;

            return { meta: { changes: 1 } };
          }

          if (normalized.includes("SET status = 'completed'")) {
            const [outputData, id, agentId] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "processing"
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "completed";
            row.output_data = outputData;

            return { meta: { changes: 1 } };
          }

          if (normalized.includes("SET status = 'failed'")) {
            const [errorMessage, id, agentId] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "processing"
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "failed";
            row.error_message = errorMessage;

            return { meta: { changes: 1 } };
          }

          throw new Error("Unexpected database write.");
        },

        async first() {
          if (sql.includes("SELECT 1 AS ok")) {
            return { ok: 1 };
          }

          return rows.get(values[0]) ?? null;
        },

        async all() {
          return { results: [] };
        }
      };
    }
  };

  return { DB, rows };
}

async function createObserverTask(DB) {
  return createAgentTask({
    db: DB,
    creatorAgentId: "production_manager",
    agentId: "system_observer",
    taskType: "agent_registry_snapshot",
    inputData: {
      requestedBy: "test"
    }
  });
}

function createEnv(DB) {
  return {
    ADMIN_API_TOKEN: TOKEN,
    DB,
    AI: {
      run() {
        throw new Error("AI calls are not allowed.");
      }
    }
  };
}

test("returns null for unrelated routes", async () => {
  const { DB } = createDatabase();

  assert.equal(
    await handleAgentTaskRunRoute(
      request("/health"),
      createEnv(DB)
    ),
    null
  );
});

test("rejects missing authorization", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", {
      agentId: "system_observer"
    }, null),
    createEnv(DB)
  );

  assert.equal(response.status, 401);
});

test("rejects incorrect admin token", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request(
      "/api/agent-tasks/1/run",
      "POST",
      { agentId: "system_observer" },
      "wrong-token"
    ),
    createEnv(DB)
  );

  assert.equal(response.status, 401);
});

test("rejects missing configured token", async () => {
  const { DB } = createDatabase();
  const env = createEnv(DB);

  delete env.ADMIN_API_TOKEN;

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", {
      agentId: "system_observer"
    }),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects unavailable database", async () => {
  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", {
      agentId: "system_observer"
    }),
    { ADMIN_API_TOKEN: TOKEN }
  );

  assert.equal(response.status, 503);
});

test("rejects unsupported HTTP methods", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "GET"),
    createEnv(DB)
  );

  assert.equal(response.status, 405);
});

test("rejects malformed JSON", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", "{bad"),
    createEnv(DB)
  );

  assert.equal(response.status, 400);
});

test("rejects missing agent ID", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", {}),
    createEnv(DB)
  );

  assert.equal(response.status, 400);
});

test("rejects invalid task IDs", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/999999999999999999999999/run", "POST", {
      agentId: "system_observer"
    }),
    createEnv(DB)
  );

  assert.equal(response.status, 400);
});

test("returns 404 for a missing task", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/999/run", "POST", {
      agentId: "system_observer"
    }),
    createEnv(DB)
  );

  assert.equal(response.status, 404);

  const result = await response.json();
  assert.equal(result.reason, "task_not_found");
});

test("executes an authorized observer task", async () => {
  const { DB, rows } = createDatabase();
  const env = createEnv(DB);

  const created = await createObserverTask(DB);
  const taskId = created.task.id;

  const response = await handleAgentTaskRunRoute(
    request(`/api/agent-tasks/${taskId}/run`, "POST", {
      agentId: "system_observer"
    }),
    env
  );

  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.success, true);
  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.equal(rows.get(taskId).status, "completed");
});

test("rejects execution by a different agent", async () => {
  const { DB } = createDatabase();

  const created = await createObserverTask(DB);

  const response = await handleAgentTaskRunRoute(
    request(`/api/agent-tasks/${created.task.id}/run`, "POST", {
      agentId: "technology_operator"
    }),
    createEnv(DB)
  );

  const result = await response.json();

  assert.equal(response.status, 409);
  assert.equal(result.reason, "agent_mismatch");
});

test("does not execute a task twice", async () => {
  const { DB } = createDatabase();

  const created = await createObserverTask(DB);
  const path = `/api/agent-tasks/${created.task.id}/run`;

  const first = await handleAgentTaskRunRoute(
    request(path, "POST", {
      agentId: "system_observer"
    }),
    createEnv(DB)
  );

  const second = await handleAgentTaskRunRoute(
    request(path, "POST", {
      agentId: "system_observer"
    }),
    createEnv(DB)
  );

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
});

test("does not expose internal database errors", async () => {
  const DB = {
    prepare() {
      throw new Error("PRIVATE_DATABASE_DETAILS");
    }
  };

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", {
      agentId: "system_observer"
    }),
    createEnv(DB)
  );

  const result = await response.json();

  assert.equal(response.status, 500);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DATABASE_DETAILS"),
    false
  );
});

test("sets secure response headers", async () => {
  const { DB } = createDatabase();

  const response = await handleAgentTaskRunRoute(
    request("/api/agent-tasks/1/run", "POST", {
      agentId: "system_observer"
    }),
    createEnv(DB)
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );
  assert.match(
    response.headers.get("Content-Type"),
    /application\/json/
  );
});

console.log("Agent Task Run Route tests passed.");
console.log("Authorization and execution security checks completed.");
console.log("No AI model calls or paid services were used.");
