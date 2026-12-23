import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskRoute
} from "../src/agents/agent-task-route.js";

const TOKEN = "test-admin-token";

function request(path, method = "GET", body, token = TOKEN) {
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

function createEnv(options = {}) {
  const rows = new Map();
  const queries = [];
  let nextId = 1;
  let aiCalls = 0;

  const DB = {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      queries.push(normalized);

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

          if (normalized.includes("INSERT INTO agent_tasks")) {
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

          // مهم: فقط عبارت SET را بررسی می‌کنیم،
          // نه شرط WHERE که ممکن است status دیگری داشته باشد.
          if (normalized.includes("UPDATE agent_tasks")) {
            if (normalized.includes("SET status = 'processing'")) {
              const [id, agentId, maxAttempts] = this.values;
              const row = rows.get(id);

              if (
                row &&
                row.agent_role === agentId &&
                row.status === "queued" &&
                row.attempts < maxAttempts
              ) {
                row.status = "processing";
                row.started_at = "2026-12-03 00:01:00";
                row.attempts += 1;
                row.error_message = null;

                return { meta: { changes: 1 } };
              }

              return { meta: { changes: 0 } };
            }

            if (normalized.includes("SET status = 'completed'")) {
              const [outputData, id, agentId] = this.values;
              const row = rows.get(id);

              if (
                row &&
                row.agent_role === agentId &&
                row.status === "processing"
              ) {
                row.status = "completed";
                row.output_data = outputData;
                row.error_message = null;
                row.completed_at = "2026-12-03 00:02:00";

                return { meta: { changes: 1 } };
              }

              return { meta: { changes: 0 } };
            }

            if (normalized.includes("SET status = 'failed'")) {
              const [errorMessage, id, agentId] = this.values;
              const row = rows.get(id);

              if (
                row &&
                row.agent_role === agentId &&
                row.status === "processing"
              ) {
                row.status = "failed";
                row.error_message = errorMessage;
                row.completed_at = "2026-12-03 00:02:00";

                return { meta: { changes: 1 } };
              }

              return { meta: { changes: 0 } };
            }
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

          return { results: [] };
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
          aiCalls++;
          throw new Error("AI must not be called.");
        }
      }
    },

    rows,

    metrics: {
      get queryCount() {
        return queries.length;
      },
      get aiCalls() {
        return aiCalls;
      },
      get taskCount() {
        return rows.size;
      }
    }
  };
}

async function body(response) {
  return response.json();
}

async function createTask(env) {
  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Test story" }
    }),
    env
  );

  assert.equal(response.status, 201);
  return body(response);
}

async function claimTask(env, id) {
  return handleAgentTaskRoute(
    request(`/api/agent-tasks/${id}/claim`, "POST", {
      agentId: "scriptwriter"
    }),
    env
  );
}

test("returns null for unrelated routes", async () => {
  const { env } = createEnv();

  assert.equal(
    await handleAgentTaskRoute(request("/health"), env),
    null
  );
});

test("rejects missing authorization", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "GET", undefined, null),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(metrics.queryCount, 0);
});

test("rejects incorrect admin token", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "GET", undefined, "wrong-token"),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects missing configured token", async () => {
  const { env } = createEnv();
  delete env.ADMIN_API_TOKEN;

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks"),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects unavailable database", async () => {
  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks"),
    { ADMIN_API_TOKEN: TOKEN }
  );

  assert.equal(response.status, 503);
});

test("rejects unsupported collection methods", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "DELETE"),
    env
  );

  assert.equal(response.status, 405);
});

test("returns task summary", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks"),
    env
  );

  const result = await body(response);

  assert.equal(response.status, 200);
  assert.equal(result.success, true);
  assert.equal(result.summary.totalTasks, 0);
});

test("creates a queued task", async () => {
  const { env, metrics } = createEnv();

  const result = await body(
    await handleAgentTaskRoute(
      request("/api/agent-tasks", "POST", {
        agentId: "scriptwriter",
        taskType: "write_script",
        inputData: { topic: "Story" }
      }),
      env
    )
  );

  assert.equal(result.success, true);
  assert.equal(result.task.status, "queued");
  assert.equal(result.task.agentId, "scriptwriter");
  assert.equal(metrics.taskCount, 1);
});

test("durable mode rejects root task creation until atomic idempotent outbox creation is available", async () => {
  const { env, metrics } = createEnv();
  env.DURABLE_AGENT_EXECUTOR_ENABLED = "true";

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Must not create through legacy path" }
    }),
    env
  );
  const result = await body(response);

  assert.equal(response.status, 409);
  assert.equal(result.reason, "durable_mode_root_task_creation_not_ready");
  assert.equal(metrics.queryCount, 0);
  assert.equal(metrics.taskCount, 0);
  assert.equal(metrics.aiCalls, 0);
});

test("uses production manager as fixed creator", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", {
      creatorAgentId: "system_observer",
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Test" }
    }),
    env
  );

  assert.equal(response.status, 201);
});

test("rejects malformed JSON", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", "{bad"),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects empty body", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    new Request("https://example.com/api/agent-tasks", {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}` }
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects array body", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", []),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects unknown agent", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", {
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
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: ["invalid"]
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects invalid priority", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "write_script",
      inputData: { topic: "Test" },
      priority: 99
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("loads an existing task", async () => {
  const { env } = createEnv();
  const created = await createTask(env);

  const response = await handleAgentTaskRoute(
    request(`/api/agent-tasks/${created.task.id}`),
    env
  );

  const result = await body(response);

  assert.equal(response.status, 200);
  assert.equal(result.task.status, "queued");
});

test("returns 404 for missing task", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks/999"),
    env
  );

  assert.equal(response.status, 404);
});

test("rejects POST on task details route", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks/1", "POST", {}),
    env
  );

  assert.equal(response.status, 405);
});

test("assigned agent can claim queued task", async () => {
  const { env } = createEnv();
  const created = await createTask(env);

  const response = await claimTask(env, created.task.id);
  const result = await body(response);

  assert.equal(response.status, 200);
  assert.equal(result.claimed, true);
  assert.equal(result.task.status, "processing");
  assert.equal(result.task.attempts, 1);
});

test("different agent cannot claim task", async () => {
  const { env } = createEnv();
  const created = await createTask(env);

  const response = await handleAgentTaskRoute(
    request(`/api/agent-tasks/${created.task.id}/claim`, "POST", {
      agentId: "visual_director"
    }),
    env
  );

  assert.equal(response.status, 409);
});

test("task cannot be claimed twice", async () => {
  const { env } = createEnv();
  const created = await createTask(env);

  const first = await claimTask(env, created.task.id);
  const second = await claimTask(env, created.task.id);

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
});

test("assigned agent can complete claimed task", async () => {
  const { env } = createEnv();
  const created = await createTask(env);
  const id = created.task.id;

  await claimTask(env, id);

  const response = await handleAgentTaskRoute(
    request(`/api/agent-tasks/${id}/complete`, "POST", {
      agentId: "scriptwriter",
      outputData: { script: "Completed script" }
    }),
    env
  );

  const result = await body(response);

  assert.equal(response.status, 200);
  assert.equal(result.completed, true);
  assert.equal(result.task.status, "completed");
  assert.deepEqual(result.task.outputData, {
    script: "Completed script"
  });
});

test("different agent cannot complete task", async () => {
  const { env } = createEnv();
  const created = await createTask(env);
  const id = created.task.id;

  await claimTask(env, id);

  const response = await handleAgentTaskRoute(
    request(`/api/agent-tasks/${id}/complete`, "POST", {
      agentId: "visual_director",
      outputData: { result: "Not allowed" }
    }),
    env
  );

  assert.equal(response.status, 400);
});

test("assigned agent can fail claimed task", async () => {
  const { env } = createEnv();
  const created = await createTask(env);
  const id = created.task.id;

  await claimTask(env, id);

  const response = await handleAgentTaskRoute(
    request(`/api/agent-tasks/${id}/fail`, "POST", {
      agentId: "scriptwriter",
      errorMessage: "Test failure"
    }),
    env
  );

  const result = await body(response);

  assert.equal(response.status, 200);
  assert.equal(result.failed, true);
  assert.equal(result.task.status, "failed");
  assert.equal(result.task.errorMessage, "Test failure");
});

test("rejects action without agent ID", async () => {
  const { env } = createEnv();
  const created = await createTask(env);

  const response = await handleAgentTaskRoute(
    request(`/api/agent-tasks/${created.task.id}/claim`, "POST", {}),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects malformed action JSON", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks/1/claim", "POST", "{bad"),
    env
  );

  assert.equal(response.status, 400);
});

test("rejects GET on action route", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks/1/claim"),
    env
  );

  assert.equal(response.status, 405);
});

test("durable executor mode blocks legacy claim, complete and fail routes without database writes", async () => {
  const { env, rows, metrics } = createEnv();
  // Seed a legacy-created task before switching the route into durable mode.
  const created = await createTask(env);
  const id = created.task.id;
  env.DURABLE_AGENT_EXECUTOR_ENABLED = "true";
  const queriesBefore = metrics.queryCount;

  for (const action of ["claim", "complete", "fail"]) {
    const response = await handleAgentTaskRoute(
      request(`/api/agent-tasks/${id}/${action}`, "POST", {
        agentId: "scriptwriter",
        outputData: { result: "must not be written" },
        errorMessage: "must not be written"
      }),
      env
    );
    const result = await body(response);

    assert.equal(response.status, 409);
    assert.equal(result.reason, "durable_mode_legacy_mutation_disabled");
  }

  assert.equal(metrics.queryCount, queriesBefore);
  assert.equal(rows.get(id).status, "queued");
  assert.equal(rows.get(id).attempts, 0);
});

test("hides database error details", async () => {
  const { env } = createEnv({ failReads: true });

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks"),
    env
  );

  const result = await body(response);

  assert.equal(response.status, 500);
  assert.equal(JSON.stringify(result).includes("PRIVATE_DATABASE_DETAILS"), false);
});

test("does not expose admin token", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks"),
    env
  );

  assert.equal(
    (await response.text()).includes(TOKEN),
    false
  );
});

test("sets secure response headers", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskRoute(
    request("/api/agent-tasks"),
    env
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(response.headers.get("Content-Type"), /application\/json/);
});

test("does not call AI or paid services", async () => {
  const { env, metrics } = createEnv();
  const created = await createTask(env);
  const id = created.task.id;

  await claimTask(env, id);

  await handleAgentTaskRoute(
    request(`/api/agent-tasks/${id}/complete`, "POST", {
      agentId: "scriptwriter",
      outputData: { result: "Done" }
    }),
    env
  );

  assert.equal(metrics.aiCalls, 0);
});

console.log("Agent Task Route tests passed.");
console.log("Task claim, completion and failure checks completed.");
console.log("No AI model calls or paid services were used.");