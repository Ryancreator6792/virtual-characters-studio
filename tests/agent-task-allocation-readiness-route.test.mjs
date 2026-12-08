
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskAllocationRoute
} from "../src/agents/agent-task-allocation-route.js";

const TOKEN = "test-admin-token";

function createEnv() {
  const metrics = {
    reads: 0,
    writes: 0,
    aiCalls: 0
  };

  const rows = [
    {
      id: 1,
      agent_id: "scriptwriter",
      task_type: "episode_outline_draft",
      status: "queued",
      priority: 8,
      attempts: 0,
      created_at: "2026-12-08 09:00:00"
    },
    {
      id: 2,
      agent_id: "scriptwriter",
      task_type: "episode_screenplay_generate",
      status: "queued",
      priority: 10,
      attempts: 1,
      created_at: "2026-12-08 10:00:00"
    },
    {
      id: 3,
      agent_id: "marketing_manager",
      task_type: "unknown_operation",
      status: "queued",
      priority: 5,
      attempts: 0,
      created_at: "2026-12-08 11:00:00"
    }
  ];

  const DB = {
    prepare() {
      return {
        bind() {
          return this;
        },

        async all() {
          metrics.reads += 1;
          return { results: rows };
        },

        async run() {
          metrics.writes += 1;
          throw new Error("Database writes are forbidden.");
        }
      };
    }
  };

  return {
    metrics,
    env: {
      ADMIN_API_TOKEN: TOKEN,
      DB,
      AI: {
        async run() {
          metrics.aiCalls += 1;
          throw new Error("AI calls are forbidden.");
        }
      }
    }
  };
}

async function getAllocationResponse(env) {
  const request = new Request(
    "https://example.com/api/agent-tasks/allocation-plan",
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${TOKEN}`
      }
    }
  );

  return handleAgentTaskAllocationRoute(request, env);
}

test("allocation API includes readiness evaluation", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.ok(body.allocationReadiness);
  assert.ok(body.allocationReadiness.summary);
  assert.ok(Array.isArray(body.allocationReadiness.decisions));
});

test("marks eligible task as ready for manual assignment review", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);
  const body = await response.json();

  const result = body.allocationReadiness.decisions.find(
    item => item.taskId === 1
  );

  assert.equal(
    result.readiness,
    "eligible_for_manual_assignment_review"
  );
  assert.equal(result.readyForAssignment, true);
  assert.equal(
    result.reason,
    "agent_capability_tool_and_permission_revalidated"
  );
});

test("keeps restricted screenplay task behind owner approval", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);
  const body = await response.json();

  const result = body.allocationReadiness.decisions.find(
    item => item.taskId === 2
  );

  assert.equal(result.readiness, "owner_approval_required");
  assert.equal(result.readyForAssignment, false);
  assert.equal(result.requiresOwnerApproval, true);
  assert.equal(result.reason, "owner_approval_required");
});

test("blocks unsupported task types in readiness evaluation", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);
  const body = await response.json();

  const result = body.allocationReadiness.decisions.find(
    item => item.taskId === 3
  );

  assert.equal(result.readiness, "blocked");
  assert.equal(result.readyForAssignment, false);
  assert.equal(result.reason, "unsupported_task_type");
});

test("returns correct readiness summary", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);
  const body = await response.json();

  assert.deepEqual(body.allocationReadiness.summary, {
    totalTasks: 3,
    readyTasks: 1,
    approvalRequiredTasks: 1,
    blockedTasks: 1
  });
});

test("readiness report keeps all automatic and paid actions disabled", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);
  const body = await response.json();

  assert.deepEqual(body.allocationReadiness.safety, {
    readOnly: true,
    automaticAssignment: false,
    automaticExecution: false,
    automaticPriorityChanges: false,
    paidAiEnabled: false,
    externalAiCallsEnabled: false,
    ownerApprovalRequiredForRestrictedTasks: true
  });
});

test("readiness evaluation does not write to database or call AI", async () => {
  const { env, metrics } = createEnv();

  const response = await getAllocationResponse(env);

  assert.equal(response.status, 200);
  assert.equal(metrics.reads, 1);
  assert.equal(metrics.writes, 0);
  assert.equal(metrics.aiCalls, 0);
});

test("readiness API response keeps secure headers", async () => {
  const { env } = createEnv();

  const response = await getAllocationResponse(env);

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(
    response.headers.get("Content-Type"),
    /application\/json/
  );
});

console.log("Allocation Readiness Route tests passed.");
console.log("Manual review, owner approval and blocked states verified.");
console.log("No automatic assignment, database writes or AI calls performed.");
