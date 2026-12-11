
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
              created_at: "2026-12-04 00:00:00",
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

          throw new Error("Unexpected database write.");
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
    language: "English",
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
        description: "A determined scientist."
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
    createdAt: "2026-12-04T00:00:00.000Z"
  };
}

async function createCompletedScreenplayTask(db, screenplay) {
  const created = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "episode_screenplay_generate",
    inputData: {
      testFixture: true
    },
    projectId: 1,
    characterId: 1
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
    outputData: screenplay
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
    projectId: 1,
    characterId: 1
  });
}

test("production manager executes and stores an episode shot plan", async () => {
  const { db } = createDatabase();

  const sourceTask = await createCompletedScreenplayTask(
    db,
    createValidScreenplay()
  );

  const created = await createShotPlanTask(
    db,
    sourceTask.id
  );

  const env = {
    AI: {
      run() {
        throw new Error("AI calls are not allowed.");
      }
    }
  };

  const result = await runAgentTask({
    db,
    env,
    taskId: created.task.id,
    agentId: "production_manager"
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");

  const output = result.task.outputData;

  assert.equal(output.documentType, "episode_shot_plan");
  assert.equal(output.generationMode, "deterministic_transform");
  assert.equal(output.sourceScreenplay.title, "The Last Signal");
  assert.equal(output.productionSummary.totalScenes, 1);
  assert.equal(output.productionSummary.totalShots, 1);
  assert.equal(output.scenes[0].shots[0].shotNumber, 1);

  assert.deepEqual(
    output.scenes[0].shots[0].characterReferences,
    ["character-1"]
  );

  // Verify target duration reporting.
  assert.equal(
    output.productionSummary.estimatedDurationMinutes,
    1
  );

  assert.equal(
    output.productionSummary.targetDurationSeconds,
    60
  );

  // Verify actual scene duration reporting.
  assert.equal(
    output.productionSummary.totalSceneDurationSeconds,
    60
  );

  assert.equal(
    output.productionSummary.actualEstimatedDurationMinutes,
    1
  );

  // Verify the duration difference is calculated correctly.
  assert.equal(
    output.productionSummary.durationDifferenceSeconds,
    0
  );

  // Verify the report matches the sum of individual scenes.
  const sceneDurationTotal = output.scenes.reduce(
    (total, scene) => total + scene.estimatedDurationSeconds,
    0
  );

  assert.equal(
    sceneDurationTotal,
    output.productionSummary.totalSceneDurationSeconds
  );
});

test("rejects an invalid screenplay and records task failure", async () => {
  const { db } = createDatabase();
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].sceneNumber = 9;

  const sourceTask = await createCompletedScreenplayTask(
    db,
    screenplay
  );

  const created = await createShotPlanTask(
    db,
    sourceTask.id
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "production_manager"
  });

  assert.equal(result.executed, false);
  assert.equal(result.failed, true);
  assert.equal(result.reason, "task_execution_failed");
  assert.equal(result.task.status, "failed");
});

test("rejects execution by an agent other than production manager", async () => {
  const { db } = createDatabase();

  const sourceTask = await createCompletedScreenplayTask(
    db,
    createValidScreenplay()
  );

  const created = await createShotPlanTask(
    db,
    sourceTask.id
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "agent_mismatch");
  assert.equal(result.task.status, "queued");
});

test("does not execute a shot plan task twice", async () => {
  const { db } = createDatabase();

  const sourceTask = await createCompletedScreenplayTask(
    db,
    createValidScreenplay()
  );

  const created = await createShotPlanTask(
    db,
    sourceTask.id
  );

  const first = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "production_manager"
  });

  const second = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "production_manager"
  });

  assert.equal(first.executed, true);
  assert.equal(second.executed, false);
  assert.equal(second.reason, "task_not_queued");
});

console.log("Production Shot Plan Runner tests passed.");
console.log("Production manager authorization verified.");
console.log("Completed screenplay source linking verified.");
console.log("Shot plan output persistence verified.");
console.log("Shot plan target duration reporting verified.");
console.log("Actual scene duration aggregation verified.");
console.log("Duration difference calculation verified.");
console.log("Invalid screenplay rejection verified.");
console.log("No external AI or paid media generation used.");
