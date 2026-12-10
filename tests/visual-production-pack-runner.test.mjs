
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTask,
  claimAgentTask,
  completeAgentTask
} from "../src/agents/agent-task-engine.js";

import {
  runAgentTask
} from "../src/agents/agent-task-runner.js";

function createDatabase() {
  const rows = new Map();
  let nextId = 1;

  const db = {
    prepare(sql) {
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async run() {
          const normalized = sql.replace(/\s+/g, " ").trim();

          if (normalized.includes("INSERT INTO agent_tasks")) {
            const [
              projectId,
              characterId,
              contentId,
              agentId,
              taskType,
              inputData,
              priority
            ] = values;

            const id = nextId++;

            rows.set(id, {
              id,
              project_id: projectId,
              character_id: characterId,
              content_id: contentId,
              agent_role: agentId,
              task_type: taskType,
              input_data: inputData,
              output_data: null,
              status: "queued",
              priority,
              attempts: 0,
              error_message: null,
              created_at: "2026-12-05 00:00:00",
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

          if (normalized.includes("SET status = 'processing'")) {
            const [id, agentId, maxAttempts] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "queued" ||
              row.attempts >= maxAttempts
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "processing";
            row.attempts += 1;

            return { meta: { changes: 1 } };
          }

          if (normalized.includes("SET status = 'completed'")) {
            const [outputData, id, agentId] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "processing"
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "completed";
            row.output_data = outputData;

            return { meta: { changes: 1 } };
          }

          if (normalized.includes("SET status = 'failed'")) {
            const [error, id, agentId] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "processing"
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "failed";
            row.error_message = error;

            return { meta: { changes: 1 } };
          }

          throw new Error(
            `Unexpected database write: ${normalized}`
          );
        },

        async first() {
          if (sql.includes("SELECT 1 AS ok")) {
            return { ok: 1 };
          }

          return rows.get(values[0]) ?? null;
        },

        async all() {
          return { results: [] };
        }
      };
    }
  };

  return { db, rows };
}

function createValidScreenplay() {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "ai_gateway",
    title: "The Last Signal",
    topic: "A mysterious signal reaches a research station.",
    genre: "Science Fiction",
    targetAudience: "General audience",
    language: "Spanish",
    durationMinutes: 1,
    logline: "A researcher discovers an unexpected signal.",

    creativeDirection: {
      tone: "Suspenseful",
      style: "Cinematic science fiction",
      continuityNotes: "Keep the station visually consistent."
    },

    characterRoster: [
      {
        id: "character-1",
        name: "Alex",
        role: "Researcher",
        description: "A determined scientist wearing a dark blue jacket."
      }
    ],

    scenes: [
      {
        sceneNumber: 1,
        heading: "INT. RESEARCH STATION - NIGHT",
        location: "Research station",
        timeOfDay: "Night",
        estimatedDurationSeconds: 60,
        visualDescription: "A dimly lit control room.",
        action: "Alex notices an unusual signal.",

        dialogue: [
          {
            character: "Alex",
            line: "That signal is impossible.",
            delivery: "Quietly."
          }
        ],

        cameraShots: [
          {
            shotType: "Wide shot",
            movement: "Slow dolly-in",
            visualPrompt: "A cinematic view of the control room."
          }
        ]
      }
    ],

    createdBy: "scriptwriter",
    createdAt: "2026-12-05T00:00:00.000Z"
  };
}

async function createCompletedScreenplayTask(db) {
  const created = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "episode_screenplay_generate",
    inputData: {
      testFixture: true
    },
    projectId: 7,
    characterId: 12
  });

  assert.equal(created.created, true);

  const claim = await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(claim.claimed, true);

  const completed = await completeAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter",
    outputData: createValidScreenplay()
  });

  assert.equal(completed.completed, true);
  assert.equal(completed.task.status, "completed");

  return completed.task;
}

async function createShotPlanTask(db, sourceScreenplayTaskId) {
  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "production_manager",
    taskType: "episode_shot_plan_create",
    inputData: {
      sourceScreenplayTaskId
    },
    projectId: 7,
    characterId: 12
  });
}

test("Production Manager and Visual Director preserve Spanish production language", async () => {
  const { db, rows } = createDatabase();

  const screenplayTask = await createCompletedScreenplayTask(db);

  assert.equal(screenplayTask.outputData.language, "Spanish");

  const productionTaskResult = await createShotPlanTask(
    db,
    screenplayTask.id
  );

  const productionTaskId = productionTaskResult.task.id;

  const env = {
    AI: {
      run() {
        throw new Error("External AI calls are forbidden in this test.");
      }
    }
  };

  const productionResult = await runAgentTask({
    db,
    env,
    taskId: productionTaskId,
    agentId: "production_manager"
  });

  assert.equal(productionResult.executed, true);
  assert.equal(productionResult.task.status, "completed");

  const shotPlan = productionResult.task.outputData;

  assert.equal(shotPlan.documentType, "episode_shot_plan");
  assert.equal(shotPlan.language, "Spanish");
  assert.equal(shotPlan.sourceScreenplay.language, "Spanish");
  assert.equal(shotPlan.sourceScreenplay.title, "The Last Signal");
  assert.equal(shotPlan.scenes.length, 1);
  assert.ok(shotPlan.productionSummary.totalShots >= 1);

  const visualTasks = [...rows.values()].filter(
    row => row.task_type === "episode_visual_pack_create"
  );

  assert.equal(visualTasks.length, 1);

  const visualTask = visualTasks[0];

  assert.equal(visualTask.agent_role, "visual_director");
  assert.equal(visualTask.status, "queued");
  assert.equal(visualTask.project_id, 7);
  assert.equal(visualTask.character_id, 12);

  const visualInput = JSON.parse(visualTask.input_data);

  assert.equal(
    visualInput.sourceShotPlanTaskId,
    productionTaskId
  );

  assert.equal(rows.get(productionTaskId).status, "completed");

  const visualResult = await runAgentTask({
    db,
    env,
    taskId: visualTask.id,
    agentId: "visual_director"
  });

  assert.equal(visualResult.executed, true);
  assert.equal(visualResult.task.status, "completed");

  const pack = visualResult.task.outputData;

  assert.equal(
    pack.documentType,
    "episode_visual_production_pack"
  );

  assert.equal(pack.generationMode, "deterministic_transform");
  assert.equal(pack.language, "Spanish");
  assert.equal(pack.sourceShotPlan.language, "Spanish");
  assert.equal(pack.sourceShotPlan.title, "The Last Signal");
  assert.ok(pack.assets.length >= 1);

  for (const asset of pack.assets) {
    assert.equal(asset.productionLanguage, "Spanish");
    assert.ok(asset.prompt.includes("Production language: Spanish."));
    assert.ok(
      asset.prompt.includes(
        "it must use Spanish."
      )
    );
    assert.equal(asset.aspectRatio, "16:9");
    assert.equal(asset.status, "draft");
    assert.equal(asset.requiresHumanReview, true);
  }

  assert.equal(
    pack.productionSafety.mediaGenerationEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.ownerApprovalRequiredForPaidGeneration,
    true
  );

  assert.equal(
    pack.productionSafety.publishingEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.requiresHumanReview,
    true
  );

  assert.equal(rows.get(visualTask.id).status, "completed");
});

test("Visual Director cannot execute a task assigned to another agent", async () => {
  const { db } = createDatabase();

  const screenplayTask = await createCompletedScreenplayTask(db);

  const productionTask = await createShotPlanTask(
    db,
    screenplayTask.id
  );

  const result = await runAgentTask({
    db,
    taskId: productionTask.task.id,
    agentId: "visual_director"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "agent_mismatch");
  assert.equal(result.task.status, "queued");
});

test("Visual Director cannot execute the same task twice", async () => {
  const { db, rows } = createDatabase();

  const screenplayTask = await createCompletedScreenplayTask(db);

  const productionTask = await createShotPlanTask(
    db,
    screenplayTask.id
  );

  const productionResult = await runAgentTask({
    db,
    taskId: productionTask.task.id,
    agentId: "production_manager"
  });

  assert.equal(productionResult.executed, true);

  const visualTask = [...rows.values()].find(
    row => row.task_type === "episode_visual_pack_create"
  );

  assert.ok(visualTask);

  const first = await runAgentTask({
    db,
    taskId: visualTask.id,
    agentId: "visual_director"
  });

  const second = await runAgentTask({
    db,
    taskId: visualTask.id,
    agentId: "visual_director"
  });

  assert.equal(first.executed, true);
  assert.equal(second.executed, false);
  assert.equal(second.reason, "task_not_queued");
});

console.log("Visual Production Pack Runner integration tests passed.");
console.log("Spanish language propagation across agent handoff verified.");
console.log("Visual production pack creation and persistence verified.");
console.log("Agent authorization and duplicate execution protection verified.");
console.log("Paid generation, external AI and publishing remain disabled.");
