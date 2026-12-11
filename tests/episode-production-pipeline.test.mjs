
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTask
} from "../src/agents/agent-task-engine.js";

import {
  runAgentTask
} from "../src/agents/agent-task-runner.js";

function createDatabase() {
  const rows = new Map();
  let nextId = 1;

  const project = {
    id: 1,
    name: "Virtual Characters Studio",
    title: "Virtual Characters Studio",
    description: "Fantasy and science-fiction story universe.",
    genre: "fantasy science fiction",
    target_audience: "Global audience",
    language: "English",
    status: "active"
  };

  const character = {
    id: 1,
    project_id: 1,
    name: "Ragnar",
    character_type: "protagonist",
    description: "A bold and intelligent adventurer.",
    status: "active",
    personality: "Bold, curious, strategic and intelligent.",
    backstory: "A mysterious hero connected to an ancient cosmic signal.",
    appearance: "Cinematic fantasy science-fiction hero.",
    voice_description: "Deep, confident and expressive.",
    language: "English",
    target_audience: "Global audience"
  };

  const db = {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async run() {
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
              created_at: "2026-12-06 00:00:00",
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
          if (normalized.includes("FROM characters c")) {
            return character;
          }

          if (normalized.includes("FROM projects")) {
            return project;
          }

          if (normalized.includes("FROM agent_tasks")) {
            return rows.get(values[0]) ?? null;
          }

          throw new Error(
            `Unexpected database read: ${normalized}`
          );
        },

        async all() {
          return { results: [] };
        }
      };
    }
  };

  return { db, rows };
}

function findTask(rows, taskType) {
  const matches = [...rows.values()].filter(
    row => row.task_type === taskType
  );

  assert.equal(
    matches.length,
    1,
    `Expected exactly one ${taskType} task`
  );

  return matches[0];
}

async function runTask(db, task, agentId, env) {
  const result = await runAgentTask({
    db,
    env,
    taskId: task.id,
    agentId
  });

  assert.equal(
    result.executed,
    true,
    `${task.task_type} should execute successfully`
  );

  assert.equal(result.task.status, "completed");

  return result.task;
}

function assertLanguage(value, stage) {
  assert.equal(
    value,
    "English",
    `${stage} must preserve the production language`
  );
}

function assertExecutionPlanLanguage(plan) {
  assertLanguage(plan.language, "Execution plan");
  assertLanguage(
    plan.sourceVisualPack.language,
    "Execution plan source"
  );

  const jobs = plan.batches.flatMap(batch => batch.jobs);

  assert.equal(
    jobs.length,
    plan.executionSummary.totalJobs
  );

  assert.ok(jobs.length > 0);

  for (const job of jobs) {
    assertLanguage(
      job.productionLanguage,
      `Execution job ${job.jobId}`
    );

    assert.equal(job.generationEnabled, false);
    assert.equal(job.provider, null);
    assert.equal(job.model, null);
    assert.equal(job.requiresHumanReview, true);
  }
}

test("runs the complete production pipeline and preserves language across every stage", async () => {
  const { db, rows } = createDatabase();

  let aiCalls = 0;

  const env = {
    DB: db,
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("AI calls are forbidden in this test.");
      }
    }
  };

  const created = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "episode_outline_draft",
    projectId: 1,
    characterId: 1,
    priority: 5,
    inputData: {
      title: "RAGNAR: THE LAST GATE",
      topic: "The Signal Beneath the Stars",
      genre: "Fantasy Science Fiction",
      audience: "Global audience",
      language: "English",
      durationMinutes: 15
    }
  });

  assert.equal(created.created, true);

  const outlineTask = await runTask(
    db,
    created.task,
    "scriptwriter",
    env
  );

  assert.equal(
    outlineTask.outputData.documentType,
    "episode_outline"
  );

  assert.equal(
    outlineTask.outputData.characterContext.name,
    "Ragnar"
  );

  assertLanguage(
    outlineTask.outputData.language,
    "Episode outline"
  );

  assertLanguage(
    outlineTask.outputData.creativeBrief.productionLanguage,
    "Outline creative brief"
  );

  const screenplayQueued = findTask(
    rows,
    "episode_screenplay_template_draft"
  );

  assert.equal(screenplayQueued.status, "queued");
  assert.equal(screenplayQueued.agent_role, "scriptwriter");

  const screenplayTask = await runTask(
    db,
    screenplayQueued,
    "scriptwriter",
    env
  );

  assert.equal(
    screenplayTask.outputData.documentType,
    "episode_screenplay"
  );

  assert.equal(
    screenplayTask.outputData.generationMode,
    "deterministic_template"
  );

  assert.ok(screenplayTask.outputData.scenes.length >= 1);

  assertLanguage(
    screenplayTask.outputData.language,
    "Screenplay"
  );

  // A completed screenplay must automatically enqueue subtitles.
  const subtitlesQueued = findTask(
    rows,
    "episode_subtitles_create"
  );

  assert.equal(subtitlesQueued.status, "queued");
  assert.equal(
    subtitlesQueued.agent_role,
    "localization_manager"
  );

  const subtitleInput = JSON.parse(
    subtitlesQueued.input_data
  );

  assert.equal(
    Number(subtitleInput.sourceScreenplayTaskId),
    screenplayTask.id
  );

  assertLanguage(
    subtitleInput.targetLanguage,
    "Subtitle task input"
  );

  // The Localization Manager must execute the queued subtitle task.
  const subtitleTask = await runTask(
    db,
    subtitlesQueued,
    "localization_manager",
    env
  );

  const subtitles = subtitleTask.outputData;

  assert.equal(
    subtitles.documentType,
    "episode_subtitles"
  );

  assert.equal(
    subtitles.generationMode,
    "deterministic_estimation"
  );

  assertLanguage(
    subtitles.language,
    "Subtitles"
  );

  assertLanguage(
    subtitles.sourceScreenplay.language,
    "Subtitle source screenplay"
  );

  assert.ok(subtitles.cueCount > 0);
  assert.ok(subtitles.cues.length > 0);

  assert.equal(
    subtitles.cueCount,
    subtitles.cues.length
  );

  assert.ok(subtitles.exports.srt.startsWith("1\n"));
  assert.ok(subtitles.exports.vtt.startsWith("WEBVTT"));

  for (const cue of subtitles.cues) {
    assertLanguage(cue.language, "Subtitle cue");
    assert.ok(cue.endMilliseconds > cue.startMilliseconds);
  }

  assert.equal(
    subtitles.productionSafety.audioGenerationEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.publishingEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.requiresHumanReview,
    true
  );

  const shotPlanQueued = findTask(
    rows,
    "episode_shot_plan_create"
  );

  assert.equal(shotPlanQueued.status, "queued");
  assert.equal(shotPlanQueued.agent_role, "production_manager");

  const shotPlanTask = await runTask(
    db,
    shotPlanQueued,
    "production_manager",
    env
  );

  const shotPlan = shotPlanTask.outputData;

  assert.equal(
    shotPlan.documentType,
    "episode_shot_plan"
  );

  assert.ok(
    shotPlan.productionSummary.totalShots >= 1
  );

  assertLanguage(shotPlan.language, "Shot plan");
  assertLanguage(
    shotPlan.sourceScreenplay.language,
    "Shot plan source screenplay"
  );

  const visualPackQueued = findTask(
    rows,
    "episode_visual_pack_create"
  );

  assert.equal(visualPackQueued.status, "queued");
  assert.equal(visualPackQueued.agent_role, "visual_director");

  const visualPackTask = await runTask(
    db,
    visualPackQueued,
    "visual_director",
    env
  );

  const visualPack = visualPackTask.outputData;

  assert.equal(
    visualPack.documentType,
    "episode_visual_production_pack"
  );

  assert.ok(visualPack.assets.length >= 1);

  assertLanguage(visualPack.language, "Visual production pack");
  assertLanguage(
    visualPack.sourceShotPlan.language,
    "Visual pack source shot plan"
  );

  for (const asset of visualPack.assets) {
    assertLanguage(
      asset.productionLanguage,
      `Visual asset ${asset.assetId}`
    );

    assert.equal(asset.requiresHumanReview, true);
    assert.equal(asset.status, "draft");
  }

  assert.equal(
    visualPack.productionSafety.mediaGenerationEnabled,
    false
  );

  assert.equal(
    visualPack.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    visualPack.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    visualPack.productionSafety.publishingEnabled,
    false
  );

  const executionQueued = findTask(
    rows,
    "episode_visual_execution_plan_create"
  );

  assert.equal(executionQueued.status, "queued");
  assert.equal(executionQueued.agent_role, "visual_director");

  const executionTask = await runTask(
    db,
    executionQueued,
    "visual_director",
    env
  );

  const plan = executionTask.outputData;

  assert.equal(
    plan.documentType,
    "episode_visual_execution_plan"
  );

  assertExecutionPlanLanguage(plan);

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

  assert.equal(
    plan.executionSummary.totalJobs,
    plan.batches.reduce(
      (total, batch) => total + batch.jobs.length,
      0
    )
  );

  const expectedTaskTypes = [
    "episode_outline_draft",
    "episode_screenplay_template_draft",
    "episode_shot_plan_create",
    "episode_subtitles_create",
    "episode_visual_pack_create",
    "episode_visual_execution_plan_create"
  ];

  const pipelineTasks = [...rows.values()].sort(
    (a, b) => a.id - b.id
  );

  assert.deepEqual(
    pipelineTasks.map(task => task.task_type),
    expectedTaskTypes
  );

  assert.ok(
    pipelineTasks.every(task => task.status === "completed")
  );

  assert.ok(
    pipelineTasks.every(
      task => task.project_id === 1 && task.character_id === 1
    )
  );

  assert.equal(aiCalls, 0);
});

console.log("Complete Episode Production Pipeline tests passed.");
console.log("Production language preservation verified across all stages.");
console.log("Automatic subtitle task creation verified.");
console.log("Localization Manager subtitle execution verified.");
console.log("SRT and VTT subtitle exports verified.");
console.log("Paid generation, external AI and publishing remain disabled.");
