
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

import {
  createVisualProductionPack
} from "../src/agents/visual-production-pack-generator.js";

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

          throw new Error(`Unexpected database write: ${normalized}`);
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

function createValidShotPlan(language = "Spanish") {
  return {
    documentType: "episode_shot_plan",
    schemaVersion: "1.0.0",
    language,
    sourceScreenplay: {
      title: "The Last Signal",
      topic: "A mysterious signal reaches a research station.",
      language
    },
    characterContinuity: [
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
        shots: [
          {
            shotNumber: 1,
            shotType: "Wide shot",
            movement: "Slow dolly-in",
            visualPrompt: "A cinematic view of a dimly lit control room.",
            characterReferences: ["character-1"]
          },
          {
            shotNumber: 2,
            shotType: "Close-up",
            movement: "Slow push-in",
            visualPrompt: "Alex studies an unusual signal on a monitor.",
            characterReferences: ["character-1"]
          }
        ]
      }
    ]
  };
}

function createValidVisualPack(language = "Spanish") {
  return createVisualProductionPack({
    shotPlan: createValidShotPlan(language)
  });
}

async function createCompletedShotPlanTask(db) {
  const created = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "production_manager",
    taskType: "episode_shot_plan_create",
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
    agentId: "production_manager"
  });

  assert.equal(claim.claimed, true);

  const completed = await completeAgentTask({
    db,
    taskId: created.task.id,
    agentId: "production_manager",
    outputData: createValidShotPlan()
  });

  assert.equal(completed.completed, true);
  assert.equal(completed.task.status, "completed");

  return completed.task;
}

async function createCompletedVisualPackTask(db) {
  const created = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "visual_director",
    taskType: "episode_visual_pack_create",
    inputData: { testFixture: true },
    projectId: 7,
    characterId: 12
  });

  assert.equal(created.created, true);

  const claim = await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "visual_director"
  });

  assert.equal(claim.claimed, true);

  const completed = await completeAgentTask({
    db,
    taskId: created.task.id,
    agentId: "visual_director",
    outputData: createValidVisualPack()
  });

  assert.equal(completed.completed, true);
  assert.equal(completed.task.status, "completed");

  return completed.task;
}

function assertSpanishExecutionPlan(plan) {
  assert.equal(plan.language, "Spanish");
  assert.equal(plan.sourceVisualPack.language, "Spanish");

  const jobs = plan.batches.flatMap(batch => batch.jobs);

  assert.equal(jobs.length, plan.executionSummary.totalJobs);
  assert.ok(jobs.length > 0);

  for (const job of jobs) {
    assert.equal(job.productionLanguage, "Spanish");
    assert.equal(job.generationEnabled, false);
    assert.equal(job.provider, null);
    assert.equal(job.model, null);
  }
}

test("Visual Director creates a safe Spanish execution plan from a completed visual pack", async () => {
  const { db } = createDatabase();

  const sourceTask = await createCompletedVisualPackTask(db);

  assert.equal(sourceTask.outputData.language, "Spanish");

  const executionTaskResult = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "visual_director",
    taskType: "episode_visual_execution_plan_create",
    inputData: {
      sourceVisualPackTaskId: sourceTask.id
    },
    projectId: 7,
    characterId: 12
  });

  assert.equal(executionTaskResult.created, true);

  const result = await runAgentTask({
    db,
    taskId: executionTaskResult.task.id,
    agentId: "visual_director",
    env: {
      AI: {
        run() {
          throw new Error("AI calls are forbidden in this test.");
        }
      }
    }
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");

  const plan = result.task.outputData;

  assert.equal(
    plan.documentType,
    "episode_visual_execution_plan"
  );

  assert.equal(plan.generationMode, "deterministic_transform");
  assert.equal(plan.sourceVisualPack.title, "The Last Signal");

  assert.equal(plan.executionSummary.totalJobs, 2);
  assert.equal(plan.executionSummary.totalBatches, 1);

  assertSpanishExecutionPlan(plan);

  assert.equal(plan.executionPolicy.mode, "review_only");
  assert.equal(plan.executionPolicy.executionEnabled, false);
  assert.equal(plan.executionPolicy.generationEnabled, false);
  assert.equal(plan.executionPolicy.externalAiCallsEnabled, false);
  assert.equal(plan.executionPolicy.paidGenerationEnabled, false);
  assert.equal(plan.executionPolicy.publishingEnabled, false);
  assert.equal(plan.executionPolicy.requiresHumanReview, true);

  assert.equal(
    plan.executionPolicy.ownerApprovalRequiredForGeneration,
    true
  );

  assert.equal(plan.batches[0].jobs.length, 2);
});

test("Visual Director automatically queues a Spanish execution plan after completing visual pack", async () => {
  const { db, rows } = createDatabase();

  const shotPlanTask = await createCompletedShotPlanTask(db);

  const visualTaskResult = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "visual_director",
    taskType: "episode_visual_pack_create",
    inputData: {
      sourceShotPlanTaskId: shotPlanTask.id
    },
    projectId: 7,
    characterId: 12
  });

  assert.equal(visualTaskResult.created, true);

  const visualTaskId = visualTaskResult.task.id;

  const env = {
    AI: {
      run() {
        throw new Error("External AI calls are forbidden in this test.");
      }
    }
  };

  const visualResult = await runAgentTask({
    db,
    env,
    taskId: visualTaskId,
    agentId: "visual_director"
  });

  assert.equal(visualResult.executed, true);
  assert.equal(visualResult.task.status, "completed");
  assert.equal(visualResult.task.outputData.language, "Spanish");

  const executionTasks = [...rows.values()].filter(
    row => row.task_type === "episode_visual_execution_plan_create"
  );

  assert.equal(executionTasks.length, 1);

  const executionTask = executionTasks[0];

  assert.equal(executionTask.agent_role, "visual_director");
  assert.equal(executionTask.status, "queued");
  assert.equal(executionTask.project_id, 7);
  assert.equal(executionTask.character_id, 12);

  const executionInput = JSON.parse(executionTask.input_data);

  assert.equal(
    executionInput.sourceVisualPackTaskId,
    visualTaskId
  );

  assert.equal(rows.get(visualTaskId).status, "completed");

  const executionResult = await runAgentTask({
    db,
    env,
    taskId: executionTask.id,
    agentId: "visual_director"
  });

  assert.equal(executionResult.executed, true);
  assert.equal(executionResult.task.status, "completed");

  const plan = executionResult.task.outputData;

  assert.equal(
    plan.documentType,
    "episode_visual_execution_plan"
  );

  assert.equal(plan.sourceVisualPack.title, "The Last Signal");
  assertSpanishExecutionPlan(plan);

  assert.equal(plan.executionPolicy.mode, "review_only");
  assert.equal(plan.executionPolicy.executionEnabled, false);
  assert.equal(plan.executionPolicy.generationEnabled, false);
  assert.equal(plan.executionPolicy.externalAiCallsEnabled, false);
  assert.equal(plan.executionPolicy.paidGenerationEnabled, false);
  assert.equal(plan.executionPolicy.publishingEnabled, false);
  assert.equal(plan.executionPolicy.requiresHumanReview, true);

  assert.equal(
    plan.executionPolicy.ownerApprovalRequiredForGeneration,
    true
  );
});

test("Visual Director cannot execute an execution plan task assigned to another agent", async () => {
  const { db } = createDatabase();

  const task = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "production_manager",
    taskType: "episode_visual_execution_plan_create",
    inputData: {
      sourceVisualPackTaskId: 1
    },
    projectId: 7,
    characterId: 12
  });

  const result = await runAgentTask({
    db,
    taskId: task.task.id,
    agentId: "visual_director"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "agent_mismatch");
  assert.equal(result.task.status, "queued");
});

console.log("Visual Execution Plan Runner integration tests passed.");
console.log("Spanish language propagation through execution jobs verified.");
console.log("Automatic Visual Pack to Execution Plan handoff verified.");
console.log("Human review and owner approval safeguards verified.");
console.log("Paid generation, external AI and publishing remain disabled.");
