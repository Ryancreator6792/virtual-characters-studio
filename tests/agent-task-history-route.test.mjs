
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskRoute
} from "../src/agents/agent-task-route.js";

const TOKEN = "test-admin-token";

function makeRequest(path, method = "GET", token = TOKEN) {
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
  const queries = [];
  const bindings = [];

  const DB = {
    prepare(sql) {
      queries.push(sql.replace(/\s+/g, " ").trim());

      return {
        values: [],

        bind(...values) {
          this.values = values;
          bindings.push(values);
          return this;
        },

        async all() {
          if (options.failReads) {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }

          return {
            results: options.rows ?? []
          };
        }
      };
    }
  };

  return {
    env: {
      ADMIN_API_TOKEN: TOKEN,
      DB
    },
    queries,
    bindings
  };
}

async function readBody(response) {
  return response.json();
}

test("returns null for unrelated routes", async () => {
  const { env } = createEnv();

  assert.equal(
    await handleAgentTaskRoute(
      makeRequest("/health"),
      env
    ),
    null
  );
});

test("requires admin authorization", async () => {
  const { env, queries } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history", "GET", null),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(queries.length, 0);
});

test("rejects incorrect admin token", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history", "GET", "wrong-token"),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects unavailable database", async () => {
  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history"),
    { ADMIN_API_TOKEN: TOKEN }
  );

  assert.equal(response.status, 503);
});

test("allows only GET requests", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history", "POST"),
    env
  );

  assert.equal(response.status, 405);
});

test("rejects invalid history limits", async () => {
  for (const limit of ["0", "-1", "51", "1.5", "abc"]) {
    const { env, queries } = createEnv();

    const response = await handleAgentTaskRoute(
      makeRequest(`/api/agent-tasks/history?limit=${limit}`),
      env
    );

    assert.equal(response.status, 400, `limit=${limit}`);
    assert.equal(queries.length, 0);
  }
});

test("returns an empty task history by default", async () => {
  const { env, bindings, queries } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(result.success, true);
  assert.equal(result.totalTasks, 0);
  assert.equal(result.limit, 20);
  assert.deepEqual(result.tasks, []);
  assert.deepEqual(bindings, [[20]]);
  assert.match(queries[0], /FROM agent_tasks/);
  assert.match(queries[0], /ORDER BY id DESC/);
  assert.match(queries[0], /LIMIT \?/);
});

test("returns safe task history fields", async () => {
  const { env } = createEnv({
    rows: [
      {
        id: 7,
        project_id: 1,
        character_id: 2,
        content_id: 3,
        agent_id: "visual_director",
        task_type: "episode_visual_execution_plan_create",
        status: "completed",
        priority: 8,
        attempts: 1,
        created_at: "2026-12-05 10:00:00",
        started_at: "2026-12-05 10:01:00",
        completed_at: "2026-12-05 10:02:00",
        input_data: "PRIVATE_INPUT",
        output_data: "PRIVATE_OUTPUT",
        error_message: "PRIVATE_ERROR"
      }
    ]
  });

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(result.totalTasks, 1);

  assert.deepEqual(result.tasks[0], {
    taskId: 7,
    projectId: 1,
    characterId: 2,
    contentId: 3,
    agentId: "visual_director",
    taskType: "episode_visual_execution_plan_create",
    status: "completed",
    priority: 8,
    attempts: 1,
    createdAt: "2026-12-05 10:00:00",
    startedAt: "2026-12-05 10:01:00",
    completedAt: "2026-12-05 10:02:00"
  });

  const serialized = JSON.stringify(result);

  assert.equal(serialized.includes("PRIVATE_INPUT"), false);
  assert.equal(serialized.includes("PRIVATE_OUTPUT"), false);
  assert.equal(serialized.includes("PRIVATE_ERROR"), false);
});

test("respects requested history limit", async () => {
  const { env, bindings } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history?limit=5"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(result.limit, 5);
  assert.deepEqual(bindings, [[5]]);
});

test("hides database error details", async () => {
  const { env } = createEnv({ failReads: true });

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history"),
    env
  );

  const result = await readBody(response);

  assert.equal(response.status, 500);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DATABASE_DETAILS"),
    false
  );
});

test("marks history response as read-only and disables execution", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history"),
    env
  );

  const result = await readBody(response);

  assert.deepEqual(result.safety, {
    readOnly: true,
    taskExecutionEnabled: false,
    aiCallsEnabled: false,
    paidServicesEnabled: false
  });
});

test("sets secure response headers", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    makeRequest("/api/agent-tasks/history"),
    env
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(
    response.headers.get("Content-Type"),
    /application\/json/
  );
});

console.log("Agent Task History Route tests passed.");
console.log("History access, validation and privacy checks completed.");
console.log("No AI calls or paid services were used.");
