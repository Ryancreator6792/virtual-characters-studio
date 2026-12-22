
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleVisualExecutionPlanReviewRoute
} from "../src/agents/visual-execution-plan-review-route.js";

const TOKEN = "test-admin-token";

function createTask() {
  return {
    id: 42,
    project_id: 7,
    character_id: 12,
    content_id: null,
    agent_role: "visual_director",
    task_type: "episode_visual_execution_plan_create",
    status: "completed",
    output_data: JSON.stringify({
      documentType: "episode_visual_execution_plan",
      schemaVersion: "1.0.0",
      generationMode: "deterministic_transform",
      sourceVisualPack: {
        title: "Test Episode",
        totalScenes: 2,
        totalAssets: 4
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
      }
    })
  };
}

function createDatabase() {
  const reviews = [];
  let nextId = 1;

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
            return createTask();
          }

          throw new Error("Unexpected query.");
        },

        async all() {
          if (sql.includes("FROM visual_execution_plan_reviews")) {
            return {
              results: reviews
                .filter(item => item.execution_plan_task_id === values[0])
                .sort((a, b) => b.id - a.id)
                .slice(0, 100)
            };
          }

          throw new Error("Unexpected query.");
        },

        async run() {
          if (sql.includes("INSERT INTO visual_execution_plan_reviews")) {
            const [taskId, decision, note] = values;

            reviews.push({
              id: nextId++,
              execution_plan_task_id: taskId,
              decision,
              reviewed_by: "owner",
              review_note: note,
              created_at: new Date().toISOString()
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

  return { db, reviews };
}

function createRequest(path, method = "GET", body) {
  const headers = {
    Authorization: `Bearer ${TOKEN}`
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function createEnv(db) {
  return {
    ADMIN_API_TOKEN: TOKEN,
    DB: db
  };
}

test("rejecting a plan without a note is blocked", async () => {
  const database = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      "POST",
      { decision: "rejected" }
    ),
    createEnv(database.db)
  );

  assert.equal(response.status, 400);
  assert.equal(database.reviews.length, 0);
});

test("rejecting a plan with an empty note is blocked", async () => {
  const database = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      "POST",
      { decision: "rejected", note: "   " }
    ),
    createEnv(database.db)
  );

  assert.equal(response.status, 400);
  assert.equal(database.reviews.length, 0);
});

test("review history preserves earlier decisions and shows the latest decision first", async () => {
  const database = createDatabase();

  const approval = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      "POST",
      {
        decision: "approved",
        note: "Initial approval."
      }
    ),
    createEnv(database.db)
  );

  assert.equal(approval.status, 201);

  const rejection = await handleVisualExecutionPlanReviewRoute(
    createRequest(
      "/api/visual-execution-plans/42/review",
      "POST",
      {
        decision: "rejected",
        note: "Revision required."
      }
    ),
    createEnv(database.db)
  );

  assert.equal(rejection.status, 201);

  const history = await handleVisualExecutionPlanReviewRoute(
    createRequest("/api/visual-execution-plans/42/reviews"),
    createEnv(database.db)
  );

  assert.equal(history.status, 200);

  const body = await history.json();

  assert.equal(body.reviews.length, 2);
  assert.equal(body.latestReview.decision, "rejected");
  assert.equal(body.reviews[0].decision, "rejected");
  assert.equal(body.reviews[1].decision, "approved");
  assert.equal(body.reviews[0].review_note, "Revision required.");
  assert.equal(body.reviews[1].review_note, "Initial approval.");
});

console.log("Visual Execution Plan Rejection Note tests passed.");
console.log("Review history preserves decisions and displays the latest first.");
