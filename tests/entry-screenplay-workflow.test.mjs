
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";

function createDatabase({ budgetEnabled = false } = {}) {
  const rows = new Map();
  const reservations = new Map();
  let nextId = 1;
  let nextUsageId = 1;

  const project = {
    id: 7,
    name: "Ocean Stories",
    title: "Ocean Stories",
    description: "Science fiction universe",
    genre: "science fiction",
    target_audience: "young adults",
    language: "English",
    status: "active"
  };

  const character = {
    id: 12,
    project_id: 7,
    name: "Aria",
    character_type: "protagonist",
    description: "An experienced ocean explorer.",
    personality: "Curious and determined",
    backstory: "Raised near the ocean.",
    appearance: "Silver hair and a blue exploration suit.",
    voice_description: "Calm and confident",
    language: "English",
    target_audience: "young adults"
  };

  const budgets = budgetEnabled
    ? [{
        id: 1,
        scope_type: "global",
        scope_id: 0,
        daily_limit_usd: 1,
        monthly_limit_usd: 10,
        enabled: 1
      }]
    : [];

  const DB = {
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

          if (normalized.includes("INSERT INTO ai_budget_reservations")) {
            const [
              budgetId,
              requestKey,
              taskId,
              projectId,
              characterId,
              amount
            ] = values;

            reservations.set(requestKey, {
              id: reservations.size + 1,
              budget_id: budgetId,
              request_key: requestKey,
              task_id: taskId,
              project_id: projectId,
              character_id: characterId,
              reserved_amount_usd: amount,
              actual_cost_usd: null,
              status: "reserved"
            });

            return { meta: { changes: 1 } };
          }

          if (normalized.includes("INSERT INTO ai_usage")) {
            return {
              meta: {
                last_row_id: nextUsageId++,
                changes: 1
              }
            };
          }

          if (normalized.includes("SET actual_cost_usd = ?")) {
            const [actualCost, requestKey] = values;
            const reservation = reservations.get(requestKey);

            if (!reservation || reservation.status !== "reserved") {
              return { meta: { changes: 0 } };
            }

            reservation.actual_cost_usd = actualCost;
            reservation.status = "completed";

            return { meta: { changes: 1 } };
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
            const [errorMessage, id, agentId] = values;
            const row = rows.get(id);

            if (
              !row ||
              row.agent_role !== agentId ||
              row.status !== "processing"
            ) {
              return { meta: { changes: 0 } };
            }

            row.status = "failed";
            row.error_message = errorMessage;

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

          if (normalized.includes("FROM ai_budget_reservations")) {
            return reservations.get(values[0]) ?? null;
          }

          throw new Error(
            `Unexpected database read: ${normalized}`
          );
        },

        async all() {
          if (normalized.includes("FROM ai_budgets")) {
            return { results: budgets };
          }

          return { results: [] };
        }
      };
    },

    async batch(statements) {
      const results = [];

      for (const statement of statements) {
        results.push(await statement.run());
      }

      return results;
    }
  };

  return {
    DB,
    rows,
    reservations
  };
}

function createValidOutline() {
  return {
    documentType: "episode_outline",
    schemaVersion: "1.1.0",
    title: "The Lost Ocean Civilization",
    topic: "A mysterious civilization beneath the ocean",
    genre: "Science Fiction",
    targetAudience: "Young adults",
    language: "English",
    durationMinutes: 15,
    logline: "An explorer discovers a hidden underwater civilization.",
    characterContext: {
      id: 12,
      name: "Aria",
      character_type: "protagonist",
      description: "An experienced ocean explorer.",
      personality: "Curious and determined"
    }
  };
}

function createValidModelScreenplay() {
  return {
    creativeDirection: {
      tone: "Mysterious and cinematic",
      style: "High-quality science fiction",
      continuityNotes: "Maintain the underwater civilization design."
    },
    scenes: [{
      sceneNumber: 1,
      heading: "EXT. UNDERWATER CITY - NIGHT",
      location: "Ancient underwater city",
      timeOfDay: "Night",
      estimatedDurationSeconds: 900,
      visualDescription: "A vast ancient city glows beneath the ocean.",
      action: "Aria discovers the entrance to the lost civilization.",
      dialogue: [{
        character: "Aria",
        line: "This city has been waiting for us.",
        delivery: "Quietly, with wonder."
      }],
      cameraShots: [{
        shotType: "Wide cinematic shot",
        movement: "Slow forward dolly",
        visualPrompt: "An immense underwater city with glowing ancient architecture."
      }]
    }]
  };
}

function createEnv(DB, { budgetApproved = false } = {}) {
  let aiCalls = 0;

  const env = {
    ADMIN_API_TOKEN: TOKEN,
    DB,

    AI: {
      async run(model, options) {
        aiCalls += 1;

        assert.equal(model, "@cf/zai-org/glm-4.7-flash");
        assert.ok(Array.isArray(options.messages));

        return {
          response: JSON.stringify(createValidModelScreenplay()),
          usage: {
            neurons: 1000,
            prompt_tokens: 100,
            completion_tokens: 200,
            total_tokens: 300
          }
        };
      }
    }
  };

  if (budgetApproved) {
    env.SCREENPLAY_MAX_COST_USD = "0.02";
  }

  return {
    env,
    get aiCalls() {
      return aiCalls;
    }
  };
}

function request(path, method, body) {
  return new Request(`https://example.com${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`
    },
    body: body === undefined
      ? undefined
      : JSON.stringify(body)
  });
}

test("Worker blocks screenplay generation without explicit cost approval", async () => {
  const { DB, rows } = createDatabase();
  const runtime = createEnv(DB);

  const createResponse = await worker.fetch(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "episode_screenplay_generate",
      projectId: 7,
      characterId: 12,
      inputData: {
        outline: createValidOutline()
      }
    }),
    runtime.env,
    {}
  );

  assert.equal(createResponse.status, 201);

  const created = await createResponse.json();
  const taskId = created.task.id;

  const runResponse = await worker.fetch(
    request(`/api/agent-tasks/${taskId}/run`, "POST", {
      agentId: "scriptwriter"
    }),
    runtime.env,
    {}
  );

  assert.equal(runResponse.status, 409);

  const result = await runResponse.json();

  assert.equal(result.success, false);
  assert.equal(result.executed, false);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.authorization.allowed, false);
  assert.equal(result.authorization.reason, "owner_approval_required");

  assert.equal(result.task.status, "queued");
  assert.equal(rows.get(taskId).status, "queued");
  assert.equal(rows.get(taskId).attempts, 0);

  assert.equal(runtime.aiCalls, 0);

  assert.equal(
    [...rows.values()].filter(
      row => row.task_type === "episode_shot_plan_create"
    ).length,
    0
  );
});

test("Worker completes the full screenplay to visual execution workflow", async () => {
  const { DB, rows, reservations } = createDatabase({
    budgetEnabled: true
  });

  const runtime = createEnv(DB, {
    budgetApproved: true
  });

  const createResponse = await worker.fetch(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "episode_screenplay_generate",
      projectId: 7,
      characterId: 12,
      inputData: {
        outline: createValidOutline()
      }
    }),
    runtime.env,
    {}
  );

  assert.equal(createResponse.status, 201);

  const created = await createResponse.json();

  assert.equal(created.success, true);
  assert.equal(created.task.status, "queued");

  const screenplayTaskId = created.task.id;

  const screenplayRunResponse = await worker.fetch(
    request(`/api/agent-tasks/${screenplayTaskId}/run`, "POST", {
      agentId: "scriptwriter"
    }),
    runtime.env,
    {}
  );

  assert.equal(screenplayRunResponse.status, 200);

  const screenplayRun = await screenplayRunResponse.json();

  assert.equal(screenplayRun.success, true);
  assert.equal(screenplayRun.executed, true);
  assert.equal(screenplayRun.task.status, "completed");

  const screenplay = screenplayRun.task.outputData;

  assert.equal(screenplay.documentType, "episode_screenplay");
  assert.equal(screenplay.generationMode, "ai_gateway");
  assert.equal(screenplay.title, "The Lost Ocean Civilization");
  assert.equal(screenplay.characterRoster[0].name, "Aria");
  assert.equal(screenplay.scenes.length, 1);
  assert.equal(rows.get(screenplayTaskId).status, "completed");

  const productionTasks = [...rows.values()].filter(
    row => row.task_type === "episode_shot_plan_create"
  );

  assert.equal(productionTasks.length, 1);

  const productionTask = productionTasks[0];

  assert.equal(productionTask.agent_role, "production_manager");
  assert.equal(productionTask.status, "queued");
  assert.equal(productionTask.project_id, 7);
  assert.equal(productionTask.character_id, 12);

  const productionInput = JSON.parse(productionTask.input_data);

  assert.equal(
    productionInput.sourceScreenplayTaskId,
    screenplayTaskId
  );

  const productionRunResponse = await worker.fetch(
    request(`/api/agent-tasks/${productionTask.id}/run`, "POST", {
      agentId: "production_manager"
    }),
    runtime.env,
    {}
  );

  assert.equal(productionRunResponse.status, 200);

  const productionRun = await productionRunResponse.json();

  assert.equal(productionRun.success, true);
  assert.equal(productionRun.executed, true);
  assert.equal(productionRun.task.status, "completed");

  const shotPlan = productionRun.task.outputData;

  assert.equal(shotPlan.documentType, "episode_shot_plan");
  assert.equal(shotPlan.generationMode, "deterministic_transform");
  assert.equal(shotPlan.sourceScreenplay.title, screenplay.title);
  assert.equal(shotPlan.productionSummary.totalScenes, 1);
  assert.equal(shotPlan.productionSummary.totalShots, 1);
  assert.equal(shotPlan.scenes[0].shots[0].shotNumber, 1);
  assert.equal(rows.get(productionTask.id).status, "completed");

  // Production Manager must automatically create a Visual Director task.
  const visualPackTasks = [...rows.values()].filter(
    row => row.task_type === "episode_visual_pack_create"
  );

  assert.equal(visualPackTasks.length, 1);

  const visualPackTask = visualPackTasks[0];

  assert.equal(visualPackTask.agent_role, "visual_director");
  assert.equal(visualPackTask.status, "queued");
  assert.equal(visualPackTask.project_id, 7);
  assert.equal(visualPackTask.character_id, 12);

  const visualPackInput = JSON.parse(visualPackTask.input_data);

  assert.equal(
    visualPackInput.sourceShotPlanTaskId,
    productionTask.id
  );

  const visualPackRunResponse = await worker.fetch(
    request(`/api/agent-tasks/${visualPackTask.id}/run`, "POST", {
      agentId: "visual_director"
    }),
    runtime.env,
    {}
  );

  assert.equal(visualPackRunResponse.status, 200);

  const visualPackRun = await visualPackRunResponse.json();

  assert.equal(visualPackRun.success, true);
  assert.equal(visualPackRun.executed, true);
  assert.equal(visualPackRun.task.status, "completed");

  const visualPack = visualPackRun.task.outputData;

  assert.equal(
    visualPack.documentType,
    "episode_visual_production_pack"
  );

  assert.equal(
    visualPack.generationMode,
    "deterministic_transform"
  );

  assert.equal(visualPack.sourceShotPlan.title, screenplay.title);
  assert.equal(visualPack.sourceShotPlan.totalScenes, 1);
  assert.equal(visualPack.sourceShotPlan.totalAssets, 1);
  assert.equal(visualPack.assets.length, 1);
  assert.equal(visualPack.assets[0].assetId, "scene-1-shot-1");
  assert.equal(visualPack.assets[0].aspectRatio, "16:9");
  assert.equal(visualPack.assets[0].status, "draft");
  assert.equal(visualPack.assets[0].requiresHumanReview, true);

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

  assert.equal(rows.get(visualPackTask.id).status, "completed");

  // A completed visual pack must create the next Visual Director task.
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
    visualPackTask.id
  );

  const executionRunResponse = await worker.fetch(
    request(`/api/agent-tasks/${executionTask.id}/run`, "POST", {
      agentId: "visual_director"
    }),
    runtime.env,
    {}
  );

  assert.equal(executionRunResponse.status, 200);

  const executionRun = await executionRunResponse.json();

  assert.equal(executionRun.success, true);
  assert.equal(executionRun.executed, true);
  assert.equal(executionRun.task.status, "completed");

  const executionPlan = executionRun.task.outputData;

  assert.equal(
    executionPlan.documentType,
    "episode_visual_execution_plan"
  );

  assert.equal(
    executionPlan.generationMode,
    "deterministic_transform"
  );

  assert.equal(
    executionPlan.sourceVisualPack.title,
    screenplay.title
  );

  assert.equal(executionPlan.executionSummary.totalJobs, 1);
  assert.equal(executionPlan.executionSummary.totalBatches, 1);
  assert.equal(executionPlan.executionSummary.plannedJobs, 1);
  assert.equal(executionPlan.executionSummary.approvedJobs, 0);
  assert.equal(executionPlan.batches.length, 1);
  assert.equal(executionPlan.batches[0].jobCount, 1);

  const visualJob = executionPlan.batches[0].jobs[0];

  assert.equal(visualJob.status, "planned");
  assert.equal(visualJob.generationEnabled, false);
  assert.equal(visualJob.provider, null);
  assert.equal(visualJob.model, null);
  assert.equal(visualJob.outputType, "image");
  assert.equal(visualJob.aspectRatio, "16:9");
  assert.equal(visualJob.requiresHumanReview, true);

  assert.equal(
    executionPlan.executionPolicy.mode,
    "review_only"
  );

  assert.equal(
    executionPlan.executionPolicy.status,
    "awaiting_human_review"
  );

  assert.equal(
    executionPlan.executionPolicy.executionEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.generationEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.externalAiCallsEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.paidGenerationEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.publishingEnabled,
    false
  );

  assert.equal(rows.get(executionTask.id).status, "completed");

  // The entire visual workflow must not make additional AI calls.
  assert.equal(runtime.aiCalls, 1);

  // Only the approved screenplay generation uses the budget system.
  assert.equal(reservations.size, 1);

  const reservation = [...reservations.values()][0];

  assert.equal(reservation.status, "completed");
  assert.equal(reservation.reserved_amount_usd, 0.02);
  assert.ok(reservation.actual_cost_usd >= 0);

  assert.equal(
    [...rows.values()].filter(
      row => row.task_type === "episode_visual_pack_create"
    ).length,
    1
  );

  assert.equal(
    [...rows.values()].filter(
      row => row.task_type === "episode_visual_execution_plan_create"
    ).length,
    1
  );
});

console.log("Worker Screenplay Workflow integration tests passed.");
console.log("Budget approval enforcement verified.");
console.log("Scriptwriter screenplay generation verified.");
console.log("Production Shot Plan generation verified.");
console.log("Visual Director Production Pack generation verified.");
console.log("Visual Execution Plan generation verified.");
console.log("Automatic task handoffs verified.");
console.log("No paid image generation or external AI call was used.");
