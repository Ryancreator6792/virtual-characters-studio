
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";

function createDatabase(characterLanguage = "Persian") {
  const rows = new Map();
  let nextId = 1;

  const projectRow = {
    id: 7,
    name: "Ocean Stories",
    title: "Ocean Stories Universe",
    description: "A science fiction story universe.",
    genre: "science fiction",
    target_audience: "young adults",
    language: "English",
    status: "active",
    secret_token: "must-not-leak",
    internal_notes: "must-not-leak"
  };

  const characterRow = {
    id: 12,
    project_id: 7,
    name: "Aria",
    character_type: "protagonist",
    description: "An ocean explorer.",
    status: "active",
    created_at: "2026-12-04 00:00:00",
    personality: "Curious, brave and analytical.",
    backstory: "Raised near the ocean, Aria searches for lost civilizations.",
    appearance: "Silver hair and blue eyes.",
    voice_description: "Calm, confident and expressive.",
    language: characterLanguage,
    target_audience: "young adults",
    private_internal_data: "must-not-leak"
  };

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
            row.started_at = "2026-12-04 00:01:00";
            row.attempts += 1;
            row.error_message = null;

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
            row.completed_at = "2026-12-04 00:02:00";
            row.error_message = null;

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
            row.completed_at = "2026-12-04 00:02:00";

            return { meta: { changes: 1 } };
          }

          throw new Error("Unexpected database write.");
        },

        async first() {
          if (normalized.includes("FROM characters c")) {
            return characterRow;
          }

          if (normalized.includes("FROM projects")) {
            return projectRow;
          }

          if (normalized.includes("FROM agent_tasks")) {
            return rows.get(values[0]) ?? null;
          }

          throw new Error("Unexpected database read.");
        },

        async all() {
          return { results: [] };
        }
      };
    }
  };

  return { DB, rows };
}

function createEnv(DB) {
  let aiCalls = 0;

  return {
    env: {
      ADMIN_API_TOKEN: TOKEN,
      DB,
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("AI calls are not allowed in this test.");
        }
      }
    },

    get aiCalls() {
      return aiCalls;
    }
  };
}

function apiRequest(path, method, body, token = TOKEN) {
  const headers = {
    "Content-Type": "application/json"
  };

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers,
    body: body === undefined
      ? undefined
      : JSON.stringify(body)
  });
}

async function createAndRunOutline({
  DB,
  env,
  language
}) {
  const createResponse = await worker.fetch(
    apiRequest(
      "/api/agent-tasks",
      "POST",
      {
        agentId: "scriptwriter",
        taskType: "episode_outline_draft",
        projectId: 7,
        characterId: 12,
        inputData: {
          topic: "A mysterious civilization beneath the ocean",
          title: "The Lost Ocean Civilization",
          genre: "science fiction",
          audience: "young adults",
          durationMinutes: 15,
          ...(language ? { language } : {})
        }
      }
    ),
    env,
    {}
  );

  assert.equal(createResponse.status, 201);

  const created = await createResponse.json();

  assert.equal(created.success, true);
  assert.equal(created.task.status, "queued");
  assert.equal(created.task.agentId, "scriptwriter");
  assert.equal(created.task.projectId, 7);
  assert.equal(created.task.characterId, 12);

  const taskId = created.task.id;

  const runResponse = await worker.fetch(
    apiRequest(
      `/api/agent-tasks/${taskId}/run`,
      "POST",
      {
        agentId: "scriptwriter"
      }
    ),
    env,
    {}
  );

  assert.equal(runResponse.status, 200);

  const executed = await runResponse.json();

  assert.equal(executed.success, true);
  assert.equal(executed.executed, true);
  assert.equal(executed.task.status, "completed");

  return {
    taskId,
    output: executed.task.outputData
  };
}

test("Persian character language selects the approval-required multilingual route", async () => {
  const { DB, rows } = createDatabase("Persian");
  const runtime = createEnv(DB);

  const { taskId, output } = await createAndRunOutline({
    DB,
    env: runtime.env
  });

  assert.equal(output.documentType, "episode_outline");
  assert.equal(output.schemaVersion, "1.1.0");
  assert.equal(output.title, "The Lost Ocean Civilization");
  assert.equal(output.topic, "A mysterious civilization beneath the ocean");
  assert.equal(output.durationMinutes, 15);

  assert.equal(output.language, "Persian");
  assert.equal(output.creativeBrief.productionLanguage, "Persian");
  assert.equal(output.createdBy, "scriptwriter");

  assert.equal(output.projectContext.id, 7);
  assert.equal(output.projectContext.name, "Ocean Stories");
  assert.equal(output.projectContext.genre, "science fiction");

  assert.equal(output.characterContext.id, 12);
  assert.equal(output.characterContext.name, "Aria");
  assert.equal(
    output.characterContext.personality,
    "Curious, brave and analytical."
  );
  assert.equal(
    output.characterContext.backstory,
    "Raised near the ocean, Aria searches for lost civilizations."
  );
  assert.equal(
    output.characterContext.appearance,
    "Silver hair and blue eyes."
  );
  assert.equal(
    output.characterContext.voice_description,
    "Calm, confident and expressive."
  );

  assert.equal(
    output.creativeBrief.projectName,
    "Ocean Stories"
  );
  assert.equal(
    output.creativeBrief.characterName,
    "Aria"
  );
  assert.equal(
    output.creativeBrief.characterPersonality,
    "Curious, brave and analytical."
  );

  assert.equal(
    Object.hasOwn(output.projectContext, "secret_token"),
    false
  );

  assert.equal(
    Object.hasOwn(output.projectContext, "internal_notes"),
    false
  );

  assert.equal(
    Object.hasOwn(output.characterContext, "private_internal_data"),
    false
  );

  assert.equal(output.storyStructure.length, 6);

  const totalPercentage = output.storyStructure.reduce(
    (sum, section) => sum + section.percentage,
    0
  );

  assert.equal(totalPercentage, 100);
  assert.equal(rows.get(taskId).status, "completed");

  const screenplayTasks = [...rows.values()].filter(
    row => row.task_type === "episode_screenplay_generate"
  );

  assert.equal(screenplayTasks.length, 1);
  assert.equal(screenplayTasks[0].status, "queued");
  assert.equal(screenplayTasks[0].agent_role, "scriptwriter");

  const screenplayTaskId = screenplayTasks[0].id;

  const blockedResponse = await worker.fetch(
    apiRequest(
      `/api/agent-tasks/${screenplayTaskId}/run`,
      "POST",
      {
        agentId: "scriptwriter"
      }
    ),
    runtime.env,
    {}
  );

  assert.equal(blockedResponse.status, 409);

  const blockedResult = await blockedResponse.json();

  assert.equal(blockedResult.success, false);
  assert.equal(blockedResult.executed, false);
  assert.equal(blockedResult.reason, "owner_approval_required");
  assert.equal(
    blockedResult.authorization.requiresOwnerApproval,
    true
  );

  assert.equal(rows.get(screenplayTaskId).status, "queued");
  assert.equal(rows.get(screenplayTaskId).attempts, 0);
  assert.equal(runtime.aiCalls, 0);
});

test("English character language selects the free deterministic screenplay route", async () => {
  const { DB, rows } = createDatabase("English");
  const runtime = createEnv(DB);

  const { taskId, output } = await createAndRunOutline({
    DB,
    env: runtime.env
  });

  assert.equal(output.language, "English");
  assert.equal(output.creativeBrief.productionLanguage, "English");
  assert.equal(rows.get(taskId).status, "completed");

  const screenplayTasks = [...rows.values()].filter(
    row => row.task_type === "episode_screenplay_template_draft"
  );

  assert.equal(screenplayTasks.length, 1);
  assert.equal(screenplayTasks[0].status, "queued");
  assert.equal(screenplayTasks[0].agent_role, "scriptwriter");

  const multilingualTasks = [...rows.values()].filter(
    row => row.task_type === "episode_screenplay_generate"
  );

  assert.equal(multilingualTasks.length, 0);
  assert.equal(runtime.aiCalls, 0);
});

test("main Worker rejects Scriptwriter task creation without authorization", async () => {
  const { DB } = createDatabase();
  const { env } = createEnv(DB);

  const response = await worker.fetch(
    apiRequest(
      "/api/agent-tasks",
      "POST",
      {
        agentId: "scriptwriter",
        taskType: "episode_outline_draft",
        projectId: 7,
        characterId: 12,
        inputData: {
          topic: "Unauthorized test"
        }
      },
      null
    ),
    env,
    {}
  );

  assert.equal(response.status, 401);
});

console.log("Main Worker Scriptwriter language routing tests passed.");
console.log("Multilingual owner approval gate verified.");
console.log("English deterministic route verified.");
console.log("Sensitive context fields are excluded.");
console.log("No external AI calls or paid services were used.");
