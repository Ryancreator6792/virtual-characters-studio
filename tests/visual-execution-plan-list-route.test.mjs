
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleVisualExecutionPlanListRoute
} from "../src/agents/visual-execution-plan-list-route.js";

const TOKEN = "test-admin-token";

function createPlan(overrides = {}) {
  return {
    documentType: "episode_visual_execution_plan",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_transform",
    sourceVisualPack: {
      title: "Test Episode",
      totalScenes: 3,
      totalAssets: 8
    },
    executionPolicy: {
      mode: "review_only",
      executionEnabled: false,
      generationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true,
      ownerApprovalRequiredForGeneration: true
    },
    ...overrides
  };
}

function createTask(overrides = {}) {
  return {
    id: 42,
    project_id: 7,
    character_id: 12,
    content_id: 15,
    agent_role: "visual_director",
    task_type: "episode_visual_execution_plan_create",
    status: "completed",
    output_data: JSON.stringify(createPlan()),
    created_at: "2026-12-05 00:00:00",
    completed_at: "2026-12-05 00:01:00",
    ...overrides
  };
}

function createDatabase(rows = [], options = {}) {
  const state = {
    queryCount: 0,
    writeCount: 0,
    boundValues: []
  };

  const db = {
    prepare(sql) {
      state.queryCount += 1;

      if (options.failQuery) {
        throw new Error("Database unavailable.");
      }

      return {
        bind(...values) {
          state.boundValues = values;
          return this;
        },

        async all() {
          if (options.failQuery) {
            throw new Error("Database query failed.");
          }

          if (!sql.includes("FROM agent_tasks")) {
            throw new Error("Unexpected database query.");
          }

          return {
            results: rows.slice(0, state.boundValues[0])
          };
        },

        async run() {
          state.writeCount += 1;
          throw new Error("Unexpected database write.");
        }
      };
    }
  };

  return { db, state };
}

function createRequest(
  path = "/api/visual-execution-plans",
  {
    method = "GET",
    token = TOKEN
  } = {}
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

function createEnv(db) {
  return {
    ADMIN_API_TOKEN: TOKEN,
    DB: db
  };
}

test("list route ignores unrelated paths", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanListRoute(
    createRequest("/api/agent-tasks"),
    createEnv(db)
  );

  assert.equal(response, null);
});

test("list route requires owner authorization", async () => {
  const { db, state } = createDatabase();

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(
      "/api/visual-execution-plans",
      { token: null }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 401);

  const body = await response.json();

  assert.equal(body.error, "Unauthorized.");
  assert.equal(state.queryCount, 0);
});

test("list route rejects an incorrect token", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(
      "/api/visual-execution-plans",
      { token: "wrong-token" }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 401);
});

test("list route allows GET only", async () => {
  const { db, state } = createDatabase();

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(
      "/api/visual-execution-plans",
      { method: "POST" }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 405);
  assert.equal(state.queryCount, 0);
});

test("list route validates database availability", async () => {
  const response = await handleVisualExecutionPlanListRoute(
    createRequest(),
    createEnv(null)
  );

  assert.equal(response.status, 503);
});

test("list route validates limit values", async t => {
  const invalidLimits = [
    "0",
    "51",
    "-1",
    "abc",
    "1.5",
    "1&limit=2"
  ];

  for (const limit of invalidLimits) {
    await t.test(`rejects limit ${limit}`, async () => {
      const { db, state } = createDatabase();

      const response = await handleVisualExecutionPlanListRoute(
        createRequest(
          `/api/visual-execution-plans?limit=${limit}`
        ),
        createEnv(db)
      );

      assert.equal(response.status, 400);
      assert.equal(state.queryCount, 0);
    });
  }
});

test("list route returns valid completed execution plans", async () => {
  const { db, state } = createDatabase([
    createTask()
  ]);

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(),
    createEnv(db)
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.success, true);
  assert.equal(body.returnedPlans, 1);
  assert.equal(body.plans.length, 1);

  assert.deepEqual(body.plans[0], {
    taskId: 42,
    projectId: 7,
    characterId: 12,
    contentId: 15,
    status: "completed",
    createdAt: "2026-12-05 00:00:00",
    completedAt: "2026-12-05 00:01:00",
    title: "Test Episode",
    totalScenes: 3,
    totalAssets: 8,
    reviewOnly: true,
    generationEnabled: false,
    paidGenerationEnabled: false
  });

  assert.equal(body.readOnly, true);
  assert.equal(body.safety.taskExecutionEnabled, false);
  assert.equal(body.safety.imageGenerationEnabled, false);
  assert.equal(body.safety.externalAiCallsEnabled, false);
  assert.equal(body.safety.paidGenerationEnabled, false);
  assert.equal(body.safety.publishingEnabled, false);

  assert.equal(state.writeCount, 0);
  assert.equal(state.boundValues[0], 100);
});

test("list route filters invalid and unsafe plans", async () => {
  const unsafePlan = createPlan();
  unsafePlan.executionPolicy.generationEnabled = true;

  const { db } = createDatabase([
    createTask({
      id: 50,
      output_data: JSON.stringify(unsafePlan)
    }),
    createTask({
      id: 49,
      task_type: "episode_visual_pack_create"
    }),
    createTask({
      id: 48,
      status: "queued"
    }),
    createTask({
      id: 47,
      output_data: "{invalid-json"
    }),
    createTask({
      id: 46
    })
  ]);

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(),
    createEnv(db)
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.plans.length, 1);
  assert.equal(body.plans[0].taskId, 46);
});

test("list route respects requested result limit", async () => {
  const rows = [
    createTask({ id: 45 }),
    createTask({ id: 44 }),
    createTask({ id: 43 })
  ];

  const { db } = createDatabase(rows);

  const response = await handleVisualExecutionPlanListRoute(
    createRequest("/api/visual-execution-plans?limit=2"),
    createEnv(db)
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.limit, 2);
  assert.equal(body.plans.length, 2);
  assert.deepEqual(
    body.plans.map(plan => plan.taskId),
    [45, 44]
  );
});

test("list route returns an empty list when no plans exist", async () => {
  const { db } = createDatabase([]);

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(),
    createEnv(db)
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.success, true);
  assert.deepEqual(body.plans, []);
  assert.equal(body.returnedPlans, 0);
});

test("list route handles database failures safely", async () => {
  const { db } = createDatabase([], {
    failQuery: true
  });

  const response = await handleVisualExecutionPlanListRoute(
    createRequest(),
    createEnv(db)
  );

  assert.equal(response.status, 500);

  const body = await response.json();

  assert.equal(
    body.error,
    "Visual execution plans could not be loaded."
  );
});

console.log("Visual Execution Plan List Route tests passed.");
console.log("Owner authorization and safe plan filtering verified.");
console.log("Read-only behavior and generation safety verified.");
