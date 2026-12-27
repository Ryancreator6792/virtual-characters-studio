
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleVisualExecutionPlanReviewRoute
} from "../src/agents/visual-execution-plan-review-route.js";

const TOKEN = "test-admin-token";

async function fingerprint(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function createPlan() {
  return {
    documentType: "episode_visual_execution_plan",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_transform",
    sourceVisualPack: {
      title: "Test Episode",
      totalScenes: 2,
      totalAssets: 4
    },
    executionSummary: {
      totalJobs: 4,
      totalBatches: 1,
      plannedJobs: 4,
      approvedJobs: 0,
      completedJobs: 0,
      blockedJobs: 0
    },
    executionPolicy: {
      mode: "review_only",
      status: "awaiting_human_review",
      executionEnabled: false,
      generationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true,
      ownerApprovalRequiredForGeneration: true,
      providerSelectionRequired: true,
      modelSelectionRequired: true,
      costEstimateRequiredBeforePaidGeneration: true
    },
    batches: [],
    createdBy: "visual_director"
  };
}

function createTask(overrides = {}) {
  return {
    id: 42,
    project_id: 7,
    character_id: 12,
    content_id: null,
    agent_role: "visual_director",
    task_type: "episode_visual_execution_plan_create",
    status: "completed",
    output_data: JSON.stringify(createPlan()),
    created_at: "2026-12-05 00:00:00",
    completed_at: "2026-12-05 00:01:00",
    ...overrides
  };
}

function createDatabase({
  task = createTask(),
  failReviewTable = false
} = {}) {
  const reviews = [];
  let nextReviewId = 1;

  const db = {
    prepare(sql) {
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async first() {
          if (sql.includes("FROM agent_tasks")) {
            return task;
          }

          throw new Error("Unexpected database query.");
        },

        async all() {
          if (failReviewTable) {
            throw new Error(
              "no such table: visual_execution_plan_reviews"
            );
          }

          if (
            sql.includes("FROM visual_execution_plan_reviews")
          ) {
            return {
              results: reviews
                .filter(
                  review =>
                    review.execution_plan_task_id === values[0]
                )
                .sort((a, b) => b.id - a.id)
                .slice(0, 100)
            };
          }

          throw new Error("Unexpected database query.");
        },

        async run() {
          if (failReviewTable) {
            throw new Error(
              "no such table: visual_execution_plan_reviews"
            );
          }

          if (
            sql.includes(
              "INSERT INTO visual_execution_plan_reviews"
            )
          ) {
            const [taskId, decision, note, planFingerprint] = values;

            reviews.push({
              id: nextReviewId++,
              execution_plan_task_id: taskId,
              decision,
              reviewed_by: "owner",
              review_note: note,
              plan_fingerprint: planFingerprint,
              created_at: "2026-12-05T00:02:00.000Z"
            });

            return {
              meta: {
                changes: 1
              }
            };
          }

          throw new Error("Unexpected database write.");
        }
      };
    }
  };

  return {
    db,
    reviews
  };
}

function createRequest(
  path,
  {
    method = "GET",
    token = TOKEN,
    body
  } = {}
) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return new Request(
    `https://example.com${path}`,
    {
      method,
      headers,
      body: body === undefined
        ? undefined
        : JSON.stringify(body)
    }
  );
}

function createEnv(db) {
  return {
    ADMIN_API_TOKEN: TOKEN,
    DB: db
  };
}

test("review route ignores unrelated paths", async () => {
  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/agent-tasks"),
    createEnv(createDatabase().db)
  );

  assert.equal(response, null);
});

test("review route requires owner authorization", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/reviews",
      { token: null }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 401);

  const body = await response.json();
  assert.equal(body.error, "Unauthorized.");
});

test("review route rejects an incorrect token", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/reviews",
      { token: "wrong-token" }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 401);
});

test("review route enforces HTTP methods", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/reviews",
      { method: "POST" }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 405);
});

test("review route validates database availability", async () => {
  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(null)
  );

  assert.equal(response.status, 503);
});

test("review route returns 404 for a missing execution task", async () => {
  const { db } = createDatabase({
    task: null
  });

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(db)
  );

  assert.equal(response.status, 404);
});

test("review route rejects tasks that are not execution plans", async () => {
  const { db } = createDatabase({
    task: createTask({
      task_type: "episode_visual_pack_create"
    })
  });

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(db)
  );

  assert.equal(response.status, 409);
});

test("review route rejects unsafe execution plan policies", async () => {
  const unsafePlan = createPlan();
  unsafePlan.executionPolicy.generationEnabled = true;

  const { db } = createDatabase({
    task: createTask({
      output_data: JSON.stringify(unsafePlan)
    })
  });

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(db)
  );

  assert.equal(response.status, 409);
});

test("review history endpoint returns task and review history", async () => {
  const { db, reviews } = createDatabase();

  reviews.push({
    id: 1,
    execution_plan_task_id: 42,
    decision: "approved",
    reviewed_by: "owner",
    review_note: "Reviewed.",
    plan_fingerprint: await fingerprint(createTask().output_data),
    created_at: "2026-12-05T00:02:00.000Z"
  });

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(db)
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.success, true);
  assert.equal(body.task.id, 42);
  assert.equal(body.task.title, "Test Episode");
  assert.equal(body.latestReview.decision, "approved");
  assert.equal(body.latestReview.matchesCurrentPlan, true);
  assert.equal(body.currentPlanFingerprint, await fingerprint(createTask().output_data));
  assert.equal(body.reviews.length, 1);
});

test("owner can approve a plan without enabling generation", async () => {
  const { db, reviews } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      {
        method: "POST",
        body: {
          decision: "approved",
          note: "Plan reviewed by owner."
        }
      }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 201);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].decision, "approved");
  assert.equal(reviews[0].reviewed_by, "owner");
  assert.equal(
    reviews[0].review_note,
    "Plan reviewed by owner."
  );

  const body = await response.json();

  assert.equal(body.success, true);
  assert.equal(body.safety.executionEnabled, false);
  assert.equal(body.safety.generationEnabled, false);
  assert.equal(body.safety.externalAiCallsEnabled, false);
  assert.equal(body.safety.paidGenerationEnabled, false);
  assert.equal(body.safety.publishingEnabled, false);
  assert.equal(
    body.safety.separateGenerationAuthorizationRequired,
    true
  );
});

test("owner can reject a plan and append review history", async () => {
  const { db, reviews } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      {
        method: "POST",
        body: {
          decision: "rejected",
          note: "Needs revisions."
        }
      }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 201);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].decision, "rejected");
  assert.equal(reviews[0].review_note, "Needs revisions.");
  assert.equal(reviews[0].plan_fingerprint, await fingerprint(createTask().output_data));
});

test("review route rejects unsupported decisions", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      {
        method: "POST",
        body: {
          decision: "execute"
        }
      }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 400);
});

test("review route rejects unsupported request fields", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      {
        method: "POST",
        body: {
          decision: "approved",
          generationEnabled: true
        }
      }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 400);
});

test("review route rejects oversized notes", async () => {
  const { db } = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      {
        method: "POST",
        body: {
          decision: "approved",
          note: "x".repeat(2001)
        }
      }
    ),
    createEnv(db)
  );

  assert.equal(response.status, 400);
});

test("review route reports a missing migration safely", async () => {
  const { db } = createDatabase({
    failReviewTable: true
  });

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(db)
  );

  assert.equal(response.status, 503);

  const body = await response.json();

  assert.match(
    body.error,
    /migration has not been applied/
  );
});

console.log("Visual Execution Plan Review Route tests passed.");
console.log("Owner authorization and review history verified.");
console.log("Approval does not enable generation, external AI or publishing.");


test("review history marks decisions for a changed plan version as stale", async () => {
  const { db, reviews } = createDatabase();
  reviews.push({ id: 1, execution_plan_task_id: 42, decision: "approved", reviewed_by: "owner", review_note: "Old approval.", plan_fingerprint: "0".repeat(64), created_at: "2026-12-05T00:02:00.000Z" });
  const response = await handleVisualExecutionPlanReviewRoute(createRequest("/api/visual-execution-plans/42/reviews"), createEnv(db));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.latestReview.matchesCurrentPlan, false);
});
