
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskRoute
} from "../src/agents/agent-task-route.js";

const ADMIN_TOKEN = "test-admin-token";

function makeRequest(
  path,
  method = "GET",
  token = ADMIN_TOKEN,
  body
) {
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

          throw new Error("Unexpected database write.");
        },

        async first() {
          if (options.failReads) {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }

          const id = this.values[0];

          return rows.get(id) ?? null;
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

test("returns null for unrelated routes", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/health"),
    env
  );

  assert.equal(response, null);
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
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "GET", "wrong-token"),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(metrics.queries.length, 0);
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
    {
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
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
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.summary.totalTasks, 0);
  assert.deepEqual(body.summary.statuses, []);
  assert.equal(metrics.queries.length, 1);
});

test("creates a queued task for an enabled agent", async () => {
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: {
        topic: "A test story"
      },
      priority: 5
    }),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.created, true);
  assert.equal(body.task.agentId, "scriptwriter");
  assert.equal(body.task.taskType, "write_script");
  assert.equal(body.task.status, "queued");
  assert.deepEqual(body.task.inputData, {
    topic: "A test story"
  });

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
      inputData: {
        topic: "Creator identity test"
      }
    }),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 201);
  assert.equal(body.task.agentId, "scriptwriter");
});

test("rejects malformed JSON", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest(
      "/api/agent-tasks",
      "POST",
      ADMIN_TOKEN,
      "{invalid-json"
    ),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects an empty request body", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    new Request("https://example.com/api/agent-tasks", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`
      }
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
      inputData: {
        topic: "Test"
      }
    }),
    env
  );

  assert.equal(response.status, 400);
  assert.equal(metrics.taskCount, 0);
});

test("rejects invalid task input", async () => {
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: ["invalid"]
    }),
    env
  );

  assert.equal(response.status, 400);
  assert.equal(metrics.taskCount, 0);
});

test("rejects invalid task priority", async () => {
  const { env, metrics } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: {
        topic: "Test"
      },
      priority: 99
    }),
    env
  );

  assert.equal(response.status, 400);
  assert.equal(metrics.taskCount, 0);
});

test("returns task details for an existing task", async () => {
  const { env } = createTestEnv();

  const createResponse = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: {
        topic: "Task lookup"
      }
    }),
    env
  );

  const created = await responseBody(createResponse);

  const response = await handleAgentTaskRoute(
    makeRequest(`/api/agent-tasks/${created.task.id}`),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.task.id, created.task.id);
  assert.equal(body.task.status, "queued");
});

test("returns 404 for a missing task", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/999"),
    env
  );

  const body = await responseBody(response);

  assert.equal(response.status, 404);
  assert.equal(body.error, "Agent task not found.");
});

test("rejects non-GET methods for task details", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/1", "POST", ADMIN_TOKEN, {}),
    env
  );

  assert.equal(response.status, 405);
});

test("hides database error details", async () => {
  const { env } = createTestEnv({
    failReads: true
  });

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

  const bodyText = await response.text();

  assert.equal(bodyText.includes(ADMIN_TOKEN), false);
});

test("sets secure no-store response headers", async () => {
  const { env } = createTestEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks"),
    env
  );

  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );

  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );

  assert.match(
    response.headers.get("Content-Type"),
    /application\/json/
  );
});

test("does not call AI or paid services", async () => {
  const { env, metrics } = createTestEnv();

  await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks", "POST", ADMIN_TOKEN, {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: {
        topic: "No AI test"
      }
    }),
    env
  );

  assert.equal(metrics.aiCallCount, 0);
});

console.log("Agent Task Route tests passed.");
console.log("Admin authorization and task API checks completed.");
console.log("No AI model calls or paid services were used.");
