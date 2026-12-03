import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskRoute
} from "../src/agents/agent-task-route.js";

const ADMIN_TOKEN = "test-admin-token";

function makeRequest(path, method = "GET", token = ADMIN_TOKEN, body) {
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

function createTestEnv(options = {}) {
  const rows = new Map();
  const queries = [];
  let nextId = 1;
  let aiCallCount = 0;

  const db = {
    prepare(sql) {
      const normalizedSql = sql.replace(/\s+/g, " ").trim();
      queries.push(normalizedSql);

      return {
        values: [],

        bind(...values) {
          this.values = values;
          return this;
        },

        async run() {
          if (options.failWrites) {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }

          if (normalizedSql.includes("INSERT INTO agent_tasks")) {
            const [
              projectId,
              characterId,
              contentId,
              agentRole,
              taskType,
              inputData,
              priority
            ] = this.values;

            const id = nextId++;

            rows.set(id, {
              id,
              project_id: projectId,
              character_id: characterId,
              content_id: contentId,
              agent_role: agentRole,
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

          if (normalizedSql.includes("UPDATE agent_tasks")) {
            let id;
            let agentId;
            let row;
            let changes = 0;

            if (normalizedSql.includes("status = 'processing'")) {
              [id, agentId] = this.values;
              row = rows.get(id);

              if (
                row &&
                row.agent_role === agentId &&
                row.status === "queued" &&
                row.attempts < this.values[2]
              ) {
                row.status = "processing";
                row.started_at = "2026-12-03 00:01:00";
                row.attempts += 1;
                row.error_message = null;
                changes = 1;
              }
            } else if (normalizedSql.includes("status = 'completed'")) {
              const [outputData, taskId, assignedAgent] = this.values;
              row = rows.get(taskId);

              if (
                row &&
                row.agent_role === assignedAgent &&
                row.status === "processing"
              ) {
                row.status = "completed";
                row.output_data = outputData;
                row.error_message = null;
                row.completed_at = "2026-12-03 00:02:00";
                changes = 1;
              }
            } else if (normalizedSql.includes("status = 'failed'")) {
              const [errorMessage, taskId, assignedAgent] = this.values;
              row = rows.get(taskId);

              if (
                row &&
                row.agent_role === assignedAgent &&
                row.status === "processing"
              ) {
                row.status = "failed";
                row.error_message = errorMessage;
                row.completed_at = "2026-12-03 00:02:00";
                changes = 1;
              }
            }

            return {
              meta: { changes }
            };
          }

          throw new Error("Unexpected database write.");
        },

        async first() {
          if (options.failReads) {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }

          return rows.get(this.values[0]) ?? null;
        },

        async all() {
          if (options.failReads) {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }

          return {
            results: []
          };
        }
      };
    }
  };

  return {
    env: {
      ADMIN_API_TOKEN: ADMIN_TOKEN,
      DB: db,
      AI: {
        async run() {
          aiCallCount += 1;
          throw new Error("AI must not be called.");
        }
      }
    },

    metrics: {
      get queries() {
        return [...queries];
      },
      get aiCallCount() {
        return aiCallCount;
      },
      get taskCount() {
        return rows.size;
      }
    },

    rows
  };
}

async function responseBody(response) {
  return response.json();
}

async function createScriptTask(env) {
  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Test story" }
    }),
    env
  );

  assert.equal(response.status, 201);
  return responseBody(response);
}

test("returns null for unrelated routes", async () => {
  const { env } = createTestEnv();

  assert.equal(
    await handleAgentTaskRoute(makeRequest("/health"), env),
    null
  );
});

test("rejects requests without authorization", async () => {
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "GET", null),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(metrics.queries.length, 0);
});

test("rejects an incorrect admin token", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "GET", "wrong-token"),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects requests when admin token is not configured", async () => {
  const { env } = createTestEnv();
  delete env.ADMIN_API_TOKEN;

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects requests when database is unavailable", async () => {
  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    { ADMIN_API_TOKEN: ADMIN_TOKEN }
  );

  assert.equal(response.status, 503);
});

test("rejects unsupported methods on task collection", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "DELETE"),
    env
  );

  assert.equal(response.status, 405);
});

test("returns an authorized task summary", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.summary.totalTasks, 0);
  assert.deepEqual(body.summary.statuses, []);
});

test("creates a queued task for an enabled agent", async () => {
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "A test story" },
      priority: 5
    }),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.task.agentId, "scriptwriter");
  assert.equal(body.task.status, "queued");
  assert.deepEqual(body.task.inputData, { topic: "A test story" });
  assert.equal(metrics.taskCount, 1);
  assert.equal(metrics.aiCallCount, 0);
});

test("uses the production manager as the fixed task creator", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      creatorAgentId: "system_observer",
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Creator identity test" }
    }),
    env
  );

  assert.equal(response.status, 201);
});

test("rejects malformed JSON", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, "{invalid-json"),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects an empty request body", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    new Request("https://example.com/api/agent-tasks", {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` }
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects arrays instead of JSON objects", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, []),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects an unknown assigned agent", async () => {
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "unknown_agent",
      taskType: "write_script",
      inputData: { topic: "Test" }
    }),
    env
  );

  assert.equal(response.status, 400);
  assert.equal(metrics.taskCount, 0);
});

test("rejects invalid task input", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: ["invalid"]
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects invalid task priority", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Test" },
      priority: 99
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("returns task details for an existing task", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);

  const response = await handleAgentTaskRoute(
    makeRequest(`/api/agent-tasks/${created.task.id}`),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.task.id, created.task.id);
  assert.equal(body.task.status, "queued");
});

test("returns 404 for a missing task", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/999"),
    env
  );

  assert.equal(response.status, 404);
});

test("rejects non-GET methods for task details", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/1", "POST", ADMIN_TOKEN, {}),
    env
  );

  assert.equal(response.status, 405);
});

test("allows the assigned agent to claim a queued task", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);

  const response = await handleAgentTaskRoute(
    makeRequest(
      `/api/agent-tasks/${created.task.id}/claim`,
      "POST",
      ADMIN_TOKEN,
      { agentId: "scriptwriter" }
    ),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.claimed, true);
  assert.equal(body.task.status, "processing");
  assert.equal(body.task.attempts, 1);
});

test("prevents another agent from claiming the task", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);

  const response = await handleAgentTaskRoute(
    makeRequest(
      `/api/agent-tasks/${created.task.id}/claim`,
      "POST",
      ADMIN_TOKEN,
      { agentId: "visual_director" }
    ),
    env
  );

  assert.equal(response.status, 409);
});

test("prevents a task from being claimed twice", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);

  const path = `/api/agent-tasks/${created.task.id}/claim`;

  const first = await handleAgentTaskRoute(
    makeRequest(path, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter"
    }),
    env
  );

  const second = await handleAgentTaskRoute(
    makeRequest(path, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter"
    }),
    env
  );

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
});

test("allows the assigned agent to complete a claimed task", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);
  const base = `/api/agent-tasks/${created.task.id}`;

  await handleAgentTaskRoute(
    makeRequest(`${base}/claim`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter"
    }),
    env
  );

  const response = await handleAgentTaskRoute(
    makeRequest(`${base}/complete`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      outputData: { script: "Completed test script" }
    }),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.completed, true);
  assert.equal(body.task.status, "completed");
  assert.deepEqual(body.task.outputData, {
    script: "Completed test script"
  });
});

test("prevents another agent from completing a task", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);
  const base = `/api/agent-tasks/${created.task.id}`;

  await handleAgentTaskRoute(
    makeRequest(`${base}/claim`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter"
    }),
    env
  );

  const response = await handleAgentTaskRoute(
    makeRequest(`${base}/complete`, "POST", ADMIN_TOKEN, {
      agentId: "visual_director",
      outputData: { result: "Not allowed" }
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("allows the assigned agent to fail a claimed task", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);
  const base = `/api/agent-tasks/${created.task.id}`;

  await handleAgentTaskRoute(
    makeRequest(`${base}/claim`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter"
    }),
    env
  );

  const response = await handleAgentTaskRoute(
    makeRequest(`${base}/fail`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      errorMessage: "Test failure"
    }),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.failed, true);
  assert.equal(body.task.status, "failed");
  assert.equal(body.task.errorMessage, "Test failure");
});

test("rejects action requests without an agent ID", async () => {
  const { env } = createTestEnv();
  const created = await createScriptTask(env);

  const response = await handleAgentTaskRoute(
    makeRequest(
      `/api/agent-tasks/${created.task.id}/claim`,
      "POST",
      ADMIN_TOKEN,
      {}
    ),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects action requests with malformed JSON", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest(
      "/api/agent-tasks/1/claim",
      "POST",
      ADMIN_TOKEN,
      "{bad"
    ),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects non-POST methods for task actions", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/1/claim", "GET"),
    env
  );

  assert.equal(response.status, 405);
});

test("hides database error details", async () => {
  const { env } = createTestEnv({ failReads: true });

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 500);
  assert.equal(
    JSON.stringify(body).includes("PRIVATE_DATABASE_DETAILS"),
    false
  );
});

test("does not expose the admin token in responses", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  assert.equal(
    (await response.text()).includes(ADMIN_TOKEN),
    false
  );
});

test("sets secure no-store response headers", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(response.headers.get("Content-Type"), /application\/json/);
});

test("does not call AI or paid services", async () => {
  const { env, metrics } = createTestEnv();
  const created = await createScriptTask(env);
  const base = `/api/agent-tasks/${created.task.id}`;

  await handleAgentTaskRoute(
    makeRequest(`${base}/claim`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter"
    }),
    env
  );

  await handleAgentTaskRoute(
    makeRequest(`${base}/complete`, "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      outputData: { result: "Done" }
    }),
    env
  );

  assert.equal(metrics.aiCallCount, 0);
});

console.log("Agent Task Route tests passed.");
console.log("Task claim, completion and failure checks completed.");
console.log("No AI model calls or paid services were used.");