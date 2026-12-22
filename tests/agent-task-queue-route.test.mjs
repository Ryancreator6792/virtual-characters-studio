import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskQueueRoute
} from "../src/agents/agent-task-queue-route.js";

const TOKEN = "test-admin-token";

function makeRequest(
  path,
  method = "GET",
  token = TOKEN
) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

function createEnv(options = {}) {
  const metrics = {
    prepareCalls: 0,
    allCalls: 0,
    writeCalls: 0,
    aiCalls: 0,
    sql: null,
    boundValues: []
  };

  const DB = {
    prepare(sql) {
      metrics.prepareCalls += 1;
      metrics.sql = sql;

      return {
        bind(...values) {
          metrics.boundValues = values;
          return this;
        },

        async all() {
          metrics.allCalls += 1;

          if (options.failReads) {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }

          return {
            results: options.rows ?? [
              {
                id: 12,
                agent_id: "visual_director",
                task_type: "create_shot_plan",
                status: "queued",
                priority: 10,
                attempts: 0,
                created_at: "2026-12-07 09:00:00",
                input_data: "PRIVATE_INPUT",
                output_data: "PRIVATE_OUTPUT",
                error_message: "PRIVATE_ERROR"
              },
              {
                id: 13,
                agent_id: "scriptwriter",
                task_type: "write_script",
                status: "queued",
                priority: 8,
                attempts: 1,
                created_at: "2026-12-07 10:00:00"
              }
            ]
          };
        },

        async run() {
          metrics.writeCalls += 1;
          throw new Error("Queue route must not write to database.");
        }
      };
    }
  };

  return {
    env: {
      ADMIN_API_TOKEN: TOKEN,
      DB,
      AI: {
        async run() {
          metrics.aiCalls += 1;
          throw new Error("AI must not be called.");
        }
      }
    },
    metrics
  };
}

async function readBody(response) {
  return response.json();
}

test("returns null for unrelated routes", async () => {
  const { env } = createEnv();

  assert.equal(
    await handleAgentTaskQueueRoute(
      makeRequest("/health"),
      env
    ),
    null
  );
});

test("rejects missing authorization", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue", "GET", null),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(metrics.prepareCalls, 0);
});

test("rejects incorrect admin token", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest(
      "/api/agent-tasks/queue",
      "GET",
      "wrong-token"
    ),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects missing configured admin token", async () => {
  const { env } = createEnv();
  delete env.ADMIN_API_TOKEN;

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  assert.equal(response.status, 401);
});

test("allows only GET requests", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue", "POST"),
    env
  );

  assert.equal(response.status, 405);
  assert.equal(metrics.prepareCalls, 0);
});

test("rejects unavailable database", async () => {
  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    {
      ADMIN_API_TOKEN: TOKEN
    }
  );

  assert.equal(response.status, 503);
});

test("returns prioritized queue with default limit", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(result.success, true);
  assert.equal(result.queue.limit, 20);
  assert.equal(result.queue.returnedTasks, 2);
  assert.equal(result.queue.tasks[0].taskId, 12);
  assert.equal(result.queue.tasks[0].priority, 10);
  assert.equal(result.queue.tasks[1].taskId, 13);
  assert.deepEqual(metrics.boundValues, [20]);
});

test("accepts a valid custom queue limit", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue?limit=7"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(result.queue.limit, 7);
  assert.deepEqual(metrics.boundValues, [7]);
});

test("rejects invalid queue limits", async () => {
  const invalidLimits = [
    "0",
    "51",
    "-1",
    "1.5",
    "abc",
    "",
    "999999999999999999999"
  ];

  for (const limit of invalidLimits) {
    const { env, metrics } = createEnv();

    const response = await handleAgentTaskQueueRoute(
      makeRequest(
        `/api/agent-tasks/queue?limit=${encodeURIComponent(limit)}`
      ),
      env
    );

    assert.equal(response.status, 400, `limit=${limit}`);
    assert.equal(metrics.prepareCalls, 0);
  }
});

test("rejects repeated queue limit parameters", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue?limit=5&limit=10"),
    env
  );

  assert.equal(response.status, 400);
  assert.equal(metrics.prepareCalls, 0);
});

test("does not expose private task data", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  const raw = await response.text();

  assert.equal(raw.includes("PRIVATE_INPUT"), false);
  assert.equal(raw.includes("PRIVATE_OUTPUT"), false);
  assert.equal(raw.includes("PRIVATE_ERROR"), false);
  assert.equal(raw.includes(TOKEN), false);
});

test("returns only safe task fields", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  const result = await readBody(response);
  const task = result.queue.tasks[0];

  assert.deepEqual(
    Object.keys(task).sort(),
    [
      "agentId",
      "attempts",
      "createdAt",
      "priority",
      "status",
      "taskId",
      "taskType"
    ].sort()
  );
});

test("hides database failure details", async () => {
  const { env } = createEnv({
    failReads: true
  });

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 500);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DATABASE_DETAILS"),
    false
  );
});

test("sets secure response headers", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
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

  assert.equal(
    response.headers.get("Referrer-Policy"),
    "no-referrer"
  );

  assert.match(
    response.headers.get("Content-Type"),
    /application\/json/
  );
});

test("does not write to database or call AI", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  assert.equal(response.status, 200);
  assert.equal(metrics.writeCalls, 0);
  assert.equal(metrics.aiCalls, 0);
  assert.equal(metrics.allCalls, 1);
});

test("uses a read-only prioritized SQL query", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskQueueRoute(
    makeRequest("/api/agent-tasks/queue"),
    env
  );

  assert.equal(response.status, 200);
  assert.match(metrics.sql, /SELECT/i);
  assert.match(metrics.sql, /ORDER BY/i);
  assert.match(metrics.sql, /priority DESC/i);
  assert.match(metrics.sql, /LIMIT \?/i);
  assert.doesNotMatch(metrics.sql, /\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
});

console.log("Agent Task Queue Route tests passed.");
console.log("Authorization, validation and privacy checks completed.");
console.log("No task execution, database writes or AI calls were performed.");