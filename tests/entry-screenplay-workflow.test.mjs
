import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";

function createDatabase() {
  const rows = new Map();
  let nextId = 1;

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

          throw new Error("Unexpected database write.");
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

function request(path, method, body) {
  return new Request(`https://example.com${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test("Worker screenplay workflow blocks execution without explicit cost approval", async () => {
  const { DB, rows } = createDatabase();

  let aiCalls = 0;

  const env = {
    ADMIN_API_TOKEN: TOKEN,
    DB,
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("AI execution is forbidden in this test.");
      }
    }
  };

  const outline = {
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

  const createResponse = await worker.fetch(
    request("/api/agent-tasks", "POST", {
      agentId: "scriptwriter",
      taskType: "episode_screenplay_generate",
      projectId: 7,
      characterId: 12,
      inputData: { outline }
    }),
    env,
    {}
  );

  assert.equal(createResponse.status, 201);

  const created = await createResponse.json();

  assert.equal(created.success, true);
  assert.equal(created.task.status, "queued");

  const taskId = created.task.id;

  const runResponse = await worker.fetch(
    request(`/api/agent-tasks/${taskId}/run`, "POST", {
      agentId: "scriptwriter"
    }),
    env,
    {}
  );

  assert.equal(runResponse.status, 409);

  const result = await runResponse.json();

  assert.equal(result.success, false);
  assert.equal(result.executed, false);
  assert.equal(result.failed, true);
  assert.equal(result.reason, "task_execution_failed");
  assert.equal(result.task.status, "failed");
  assert.equal(result.task.attempts, 1);

  assert.equal(rows.get(taskId).status, "failed");
  assert.equal(rows.get(taskId).error_message, "Task execution failed.");
  assert.equal(aiCalls, 0);
});

console.log("Worker Screenplay Workflow integration test passed.");
console.log("API task creation and execution route verified.");
console.log("Missing cost approval blocks screenplay generation.");
console.log("No external AI calls or paid services were used.");