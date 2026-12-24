
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskAllocationRoute
} from "../src/agents/agent-task-allocation-route.js";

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
  const metrics = {
    prepareCalls: 0,
    allCalls: 0,
    writeCalls: 0,
    aiCalls: 0,
    sql: null,
    boundValues: []
  };

  const rows = options.rows ?? [
    {
      id: 1,
      agent_id: "scriptwriter",
      task_type: "episode_outline_draft",
      status: "queued",
      priority: 8,
      attempts: 0,
      created_at: "2026-12-07 09:00:00",
      total_queued_tasks: 3,
      unattributed_queued_tasks: 0
    },
    {
      id: 2,
      agent_id: "scriptwriter",
      task_type: "episode_screenplay_generate",
      status: "queued",
      priority: 10,
      attempts: 1,
      created_at: "2026-12-07 10:00:00",
      total_queued_tasks: 3,
      unattributed_queued_tasks: 0
    },
    {
      id: 3,
      agent_id: "marketing_manager",
      task_type: "unknown_operation",
      status: "queued",
      priority: 5,
      attempts: 0,
      created_at: "2026-12-07 11:00:00",
      total_queued_tasks: 3,
      unattributed_queued_tasks: 0
    }
  ];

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

          return { results: rows };
        },

        async run() {
          metrics.writeCalls += 1;
          throw new Error("Database writes are forbidden.");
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
          throw new Error("AI calls are forbidden.");
        }
      }
    },
    metrics
  };
}

test("returns null for unrelated routes", async () => {
  const { env } = createEnv();

  assert.equal(
    await handleAgentTaskAllocationRoute(
      makeRequest("/health"),
      env
    ),
    null
  );
});

test("rejects missing authorization", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan", "GET", null),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(metrics.prepareCalls, 0);
});

test("rejects incorrect admin token", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest(
      "/api/agent-tasks/allocation-plan",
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

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  assert.equal(response.status, 401);
});

test("allows only GET requests", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan", "POST"),
    env
  );

  assert.equal(response.status, 405);
  assert.equal(metrics.prepareCalls, 0);
});

test("rejects unavailable database", async () => {
  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    { ADMIN_API_TOKEN: TOKEN }
  );

  assert.equal(response.status, 503);
});

test("returns a valid allocation plan with default limit", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.success, true);
  assert.equal(result.source.limit, 20);
  assert.equal(result.source.returnedTasks, 3);
  assert.equal(result.source.totalQueuedTasks, 3);
  assert.equal(result.source.unattributedQueuedTasks, 0);
  assert.equal(result.source.queuedTasksWithNonemptyRole, 3);
  assert.equal(result.allocationPlan.summary.totalTasks, 3);
  assert.deepEqual(metrics.boundValues, [20]);
});

test("recognizes an assigned eligible Scriptwriter", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const result = await response.json();
  const decision = result.allocationPlan.decisions.find(
    item => item.taskId === 1
  );

  assert.equal(decision.recommendedAgentId, "scriptwriter");
  assert.equal(decision.decision, "ready");
  assert.equal(decision.eligible, true);
});

test("requires owner approval for restricted screenplay generation", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const result = await response.json();
  const decision = result.allocationPlan.decisions.find(
    item => item.taskId === 2
  );

  assert.equal(decision.decision, "approval_required");
  assert.equal(decision.requiresOwnerApproval, true);
  assert.equal(decision.eligible, false);
  assert.equal(decision.risk, "potential_ai_cost");
});

test("marks unsupported task types as unsupported", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const result = await response.json();
  const decision = result.allocationPlan.decisions.find(
    item => item.taskId === 3
  );

  assert.equal(decision.decision, "unsupported");
  assert.equal(decision.eligible, false);
  assert.equal(decision.recommendedAgentId, null);
});

test("accepts a valid custom allocation limit", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan?limit=7"),
    env
  );

  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.source.limit, 7);
  assert.deepEqual(metrics.boundValues, [7]);
});

test("rejects invalid allocation limits", async () => {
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

    const response = await handleAgentTaskAllocationRoute(
      makeRequest(
        `/api/agent-tasks/allocation-plan?limit=${encodeURIComponent(limit)}`
      ),
      env
    );

    assert.equal(response.status, 400, `limit=${limit}`);
    assert.equal(metrics.prepareCalls, 0);
  }
});

test("rejects repeated allocation limit parameters", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest(
      "/api/agent-tasks/allocation-plan?limit=5&limit=10"
    ),
    env
  );

  assert.equal(response.status, 400);
  assert.equal(metrics.prepareCalls, 0);
});

test("declares all automatic and paid operations disabled", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const result = await response.json();

  assert.deepEqual(result.safety, {
    readOnly: true,
    automaticAssignment: false,
    automaticExecution: false,
    automaticPriorityChanges: false,
    paidAiEnabled: false,
    externalAiCallsEnabled: false,
    ownerApprovalRequiredForRestrictedTasks: true
  });
});

test("does not write to database or call AI", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  assert.equal(response.status, 200);
  assert.equal(metrics.writeCalls, 0);
  assert.equal(metrics.aiCalls, 0);
  assert.equal(metrics.allCalls, 1);
});

test("does not expose private database task data", async () => {
  const { env } = createEnv({
    rows: [{
      id: 1,
      agent_id: "scriptwriter",
      task_type: "episode_outline_draft",
      status: "queued",
      priority: 5,
      attempts: 0,
      created_at: "2026-12-07 09:00:00",
      input_data: "PRIVATE_INPUT",
      output_data: "PRIVATE_OUTPUT",
      error_message: "PRIVATE_ERROR"
    }]
  });

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const raw = await response.text();

  assert.equal(raw.includes("PRIVATE_INPUT"), false);
  assert.equal(raw.includes("PRIVATE_OUTPUT"), false);
  assert.equal(raw.includes("PRIVATE_ERROR"), false);
  assert.equal(raw.includes(TOKEN), false);
});

test("hides database failure details", async () => {
  const { env } = createEnv({ failReads: true });

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  const result = await response.json();

  assert.equal(response.status, 500);
  assert.equal(
    JSON.stringify(result).includes("PRIVATE_DATABASE_DETAILS"),
    false
  );
});

test("sets secure response headers", async () => {
  const { env } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(response.headers.get("Content-Type"), /application\/json/);
});

test("uses a read-only SQL query", async () => {
  const { env, metrics } = createEnv();

  const response = await handleAgentTaskAllocationRoute(
    makeRequest("/api/agent-tasks/allocation-plan"),
    env
  );

  assert.equal(response.status, 200);
  assert.match(metrics.sql, /SELECT/i);
  assert.match(metrics.sql, /ORDER BY/i);
  assert.match(metrics.sql, /LIMIT \?/i);
  assert.doesNotMatch(
    metrics.sql,
    /\bINSERT\b|\bUPDATE\b|\bDELETE\b/i
  );
});

console.log("Agent Task Allocation Route tests passed.");
console.log("Authorization, planning and privacy checks completed.");
console.log("No task assignment, execution, database writes or AI calls were performed.");
