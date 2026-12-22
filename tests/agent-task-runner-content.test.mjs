
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTask
} from "../src/agents/agent-task-engine.js";

import {
  runAgentTask
} from "../src/agents/agent-task-runner.js";

function createDatabase({
  projectLanguage = "English",
  characterLanguage = "English"
} = {}) {
  const rows = new Map();
  let nextId = 1;

  const project = {
    id: 7,
    name: "Global Stories",
    title: "Global Stories",
    description: "A multilingual story universe.",
    genre: "science fiction",
    target_audience: "Global audience",
    language: projectLanguage,
    status: "active"
  };

  const character = {
    id: 12,
    project_id: 7,
    name: "Astra",
    character_type: "protagonist",
    description: "An experienced space explorer.",
    status: "active",
    personality: "Curious and determined.",
    backstory: "A traveler searching for a new civilization.",
    appearance: "A cinematic science-fiction explorer.",
    voice_description: "Calm and confident.",
    language: characterLanguage,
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
              created_at: "2026-12-10 00:00:00",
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
          if (normalized.includes("SELECT 1 AS ok")) {
            return { ok: 1 };
          }

          if (normalized.includes("FROM characters c")) {
            return character;
          }

          if (normalized.includes("FROM projects")) {
            return project;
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

async function createScriptwriterTask(
  db,
  inputData,
  {
    taskType = "episode_outline_draft",
    projectId = 7,
    characterId = 12
  } = {}
) {
  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType,
    projectId,
    characterId,
    inputData
  });
}

async function runOutline(db, inputData, options = {}) {
  const created = await createScriptwriterTask(
    db,
    inputData,
    options
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter",
    env: {
      AI: {
        run() {
          throw new Error("AI calls are not allowed in this test.");
        }
      }
    }
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");

  return {
    outline: result.task.outputData,
    rows: options.rows
  };
}

test("creates a structured episode outline without AI calls", async () => {
  const { db } = createDatabase();

  const created = await createScriptwriterTask(db, {
    topic: "A mysterious city beneath the ocean",
    title: "The Lost City",
    genre: "science fiction",
    audience: "young adults",
    language: "English",
    durationMinutes: 15
  });

  const result = await runAgentTask({
    db,
    env: {
      AI: {
        run() {
          throw new Error("AI calls are not allowed.");
        }
      }
    },
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");

  const output = result.task.outputData;

  assert.equal(output.documentType, "episode_outline");
  assert.equal(output.schemaVersion, "1.1.0");
  assert.equal(output.generationMode, "deterministic_template");
  assert.equal(output.requiresHumanReview, true);
  assert.equal(output.title, "The Lost City");
  assert.equal(output.topic, "A mysterious city beneath the ocean");
  assert.equal(output.language, "English");
  assert.equal(output.durationMinutes, 15);
  assert.equal(output.storyStructure.length, 6);

  assert.equal(output.projectContext.id, 7);
  assert.equal(output.projectContext.name, "Global Stories");
  assert.equal(output.characterContext.id, 12);
  assert.equal(output.characterContext.name, "Astra");

  const totalPercentage = output.storyStructure.reduce(
    (sum, section) => sum + section.percentage,
    0
  );

  assert.equal(totalPercentage, 100);
});

test("character language takes priority over project language when no language is requested", async () => {
  const { db, rows } = createDatabase({
    projectLanguage: "English",
    characterLanguage: "Spanish"
  });

  const created = await createScriptwriterTask(db, {
    topic: "A journey beyond the stars"
  });

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, true);

  const outline = result.task.outputData;

  assert.equal(outline.language, "Spanish");
  assert.equal(
    outline.creativeBrief.productionLanguage,
    "Spanish"
  );

  const screenplayTasks = [...rows.values()].filter(
    row => row.task_type === "episode_screenplay_generate"
  );

  assert.equal(screenplayTasks.length, 1);
  assert.equal(screenplayTasks[0].status, "queued");

  const screenplayInput = JSON.parse(
    screenplayTasks[0].input_data
  );

  assert.equal(screenplayInput.outline.language, "Spanish");
});

test("explicit requested language takes priority over character and project languages", async () => {
  const { db, rows } = createDatabase({
    projectLanguage: "English",
    characterLanguage: "Spanish"
  });

  const created = await createScriptwriterTask(db, {
    topic: "The hidden world",
    language: "Turkish"
  });

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, true);

  const outline = result.task.outputData;

  assert.equal(outline.language, "Turkish");
  assert.equal(
    outline.creativeBrief.productionLanguage,
    "Turkish"
  );

  const screenplayTasks = [...rows.values()].filter(
    row => row.task_type === "episode_screenplay_generate"
  );

  assert.equal(screenplayTasks.length, 1);

  const screenplayInput = JSON.parse(
    screenplayTasks[0].input_data
  );

  assert.equal(screenplayInput.outline.language, "Turkish");
});

test("project language is used when no character is attached", async () => {
  const { db, rows } = createDatabase({
    projectLanguage: "German",
    characterLanguage: "Spanish"
  });

  const created = await createScriptwriterTask(
    db,
    {
      topic: "A new civilization"
    },
    {
      projectId: 7,
      characterId: null
    }
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, true);

  const outline = result.task.outputData;

  assert.equal(outline.language, "German");
  assert.equal(
    outline.creativeBrief.productionLanguage,
    "German"
  );

  const screenplayTasks = [...rows.values()].filter(
    row => row.task_type === "episode_screenplay_generate"
  );

  assert.equal(screenplayTasks.length, 1);
});

test("rejects episode outlines without a topic", async () => {
  const { db } = createDatabase();

  const created = await createScriptwriterTask(db, {
    title: "Missing Topic"
  });

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, false);
  assert.equal(result.failed, true);
  assert.equal(result.reason, "task_execution_failed");
  assert.equal(result.task.status, "failed");
});

test("rejects episode durations above 60 minutes", async () => {
  const { db } = createDatabase();

  const created = await createScriptwriterTask(db, {
    topic: "Test episode",
    durationMinutes: 61
  });

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, false);
  assert.equal(result.failed, true);
  assert.equal(result.reason, "task_execution_failed");
});

test("rejects execution by an unauthorized agent", async () => {
  const { db } = createDatabase();

  const created = await createScriptwriterTask(db, {
    topic: "Authorized agent test"
  });

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "agent_mismatch");
  assert.equal(result.task.status, "queued");
});

test("does not execute a content task more than once", async () => {
  const { db } = createDatabase();

  const created = await createScriptwriterTask(db, {
    topic: "Duplicate execution test"
  });

  const first = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  const second = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(first.executed, true);
  assert.equal(second.executed, false);
  assert.equal(second.reason, "task_not_queued");
});

test("blocks screenplay generation before claiming it without owner approval", async () => {
  const { db, rows } = createDatabase();

  let aiCalls = 0;

  const outline = {
    documentType: "episode_outline",
    schemaVersion: "1.1.0",
    title: "The Lost City",
    topic: "A mysterious city beneath the ocean",
    genre: "Science Fiction",
    targetAudience: "Young adults",
    language: "English",
    durationMinutes: 15,
    logline: "An explorer discovers a hidden underwater city.",
    characterContext: {
      id: 10,
      name: "Astra",
      character_type: "protagonist",
      description: "An experienced underwater explorer.",
      personality: "Curious and determined"
    }
  };

  const created = await createScriptwriterTask(
    db,
    { outline },
    {
      taskType: "episode_screenplay_generate"
    }
  );

  const env = {
    DB: db,
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("AI execution must not happen.");
      }
    }
  };

  const result = await runAgentTask({
    db,
    env,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, false);
  assert.equal(result.failed, undefined);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.authorization.allowed, false);
  assert.equal(
    result.authorization.reason,
    "owner_approval_required"
  );
  assert.equal(result.task.status, "queued");
  assert.equal(result.task.attempts, 0);
  assert.equal(rows.get(created.task.id).status, "queued");
  assert.equal(aiCalls, 0);
});

console.log("Agent Task Runner Content tests passed.");
console.log("Production language precedence verified.");
console.log("Character, project and explicit language selection verified.");
console.log("Owner approval is enforced before task claiming.");
console.log("No external AI calls or paid services were used.");
