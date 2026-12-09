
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
  let insertedReviews = 0;

  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },

        async first() {
          if (sql.includes("FROM agent_tasks")) {
            return createTask();
          }

          throw new Error("Unexpected query.");
        },

        async run() {
          if (sql.includes("INSERT INTO visual_execution_plan_reviews")) {
            insertedReviews += 1;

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
    getInsertedReviews: () => insertedReviews
  };
}

function createRequest(note) {
  return new Request(
    "https://example.com/api/visual-execution-plans/42/review",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        decision: "rejected",
        ...(note === undefined ? {} : { note })
      })
    }
  );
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
    createRequest(undefined),
    createEnv(database.db)
  );

  assert.equal(response.status, 400);

  const body = await response.json();

  assert.match(body.error, /note is required/i);
  assert.equal(database.getInsertedReviews(), 0);
});

test("rejecting a plan with an empty note is blocked", async () => {
  const database = createDatabase();

  const response = await handleVisualExecutionPlanReviewRoute(
    createRequest("   "),
    createEnv(database.db)
  );

  assert.equal(response.status, 400);
  assert.equal(database.getInsertedReviews(), 0);
});

console.log("Visual Execution Plan Rejection Note tests passed.");
console.log("Empty rejection notes are blocked without database writes.");
