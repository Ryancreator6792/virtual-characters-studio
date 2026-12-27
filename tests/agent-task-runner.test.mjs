
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTask
} from "../src/agents/agent-task-engine.js";

import {
  runAgentTask
} from "../src/agents/agent-task-runner.js";

import {
  authorizeAgentTaskExecution
} from "../src/agents/agent-task-runtime-authorization.js";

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
              created_at: "2026-12-03 00:00:00",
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
          return {
            results: []
          };
        }
      };
    }
  };

  return { db, rows };
}

async function createObserverTask(db, taskType) {
  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "system_observer",
    taskType,
    inputData: {
      requestedBy: "test"
    }
  });
}

async function createSubtitleTranslationTask(db) {
  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "localization_manager",
    taskType: "episode_subtitle_translation_create",
    inputData: {
      sourceScreenplayTaskId: 100,
      targetLanguage: "German"
    },
    projectId: 10,
    characterId: 20,
    contentId: 30
  });
}

test("executes an authorized agent registry snapshot", async () => {
  const { db } = createDatabase();

  const created = await createObserverTask(
    db,
    "agent_registry_snapshot"
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.equal(
    result.task.outputData.registryVersion,
    "1.1.0"
  );
  assert.equal(
    result.task.outputData.totalAgents,
    11
  );
});

test("executes a read-only system health check", async () => {
  const { db } = createDatabase();

  const created = await createObserverTask(
    db,
    "system_health_check"
  );

  const env = {
    DB: db,
    AI: {
      run() {
        throw new Error("AI calls are not allowed in this test.");
      }
    }
  };

  const result = await runAgentTask({
    db,
    env,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.equal(
    result.task.outputData.systemStatus,
    "healthy"
  );
});

test("executes a read-only task queue summary", async () => {
  const { db } = createDatabase();

  const created = await createObserverTask(
    db,
    "task_queue_summary"
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.equal(result.task.outputData.totalTasks, 0);
  assert.deepEqual(result.task.outputData.statuses, []);
});

test("rejects execution by a different agent", async () => {
  const { db } = createDatabase();

  const created = await createObserverTask(
    db,
    "agent_registry_snapshot"
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "technology_operator"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "agent_mismatch");
  assert.equal(result.task.status, "queued");
});

test("rejects unsupported task types without claiming them", async () => {
  const { db } = createDatabase();

  const created = await createObserverTask(
    db,
    "unsupported_operation"
  );

  const result = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "unsupported_task_type");
  assert.equal(result.task.status, "queued");
});

test("does not execute a task twice", async () => {
  const { db } = createDatabase();

  const created = await createObserverTask(
    db,
    "agent_registry_snapshot"
  );

  const first = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  const second = await runAgentTask({
    db,
    taskId: created.task.id,
    agentId: "system_observer"
  });

  assert.equal(first.executed, true);
  assert.equal(second.executed, false);
  assert.equal(second.reason, "task_not_queued");
});

test("durable executor mode fails closed instead of falling back to legacy execution", async () => {
  const { db, rows } = createDatabase();
  const created = await createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "episode_screenplay_generate",
    inputData: { topic: "A protected provider-backed screenplay request" }
  });
  let aiCalls = 0;

  const result = await runAgentTask({
    db,
    env: {
      DURABLE_AGENT_EXECUTOR_ENABLED: "true",
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("AI execution must not be reached.");
        }
      }
    },
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_executor_task_not_allowlisted");
  assert.equal(result.task.status, "queued");
  assert.equal(rows.get(created.task.id).status, "queued");
  assert.equal(rows.get(created.task.id).attempts, 0);
  assert.equal(aiCalls, 0);
});

test("rejects unavailable agents", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => runAgentTask({
      db,
      taskId: 1,
      agentId: "unknown_agent"
    }),
    /Agent is unavailable/
  );
});

test("rejects a missing database", async () => {
  await assert.rejects(
    () => runAgentTask({
      taskId: 1,
      agentId: "system_observer"
    }),
    /valid D1 database/
  );
});

test("blocks subtitle translation when owner approval is absent", () => {
  const result = authorizeAgentTaskExecution({
    taskType: "episode_subtitle_translation_create",
    agentId: "localization_manager"
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.requiresOwnerApproval, true);
  assert.equal(result.risk, "potential_ai_cost");
});

test("accepts subtitle translation authorization only with explicit approval", () => {
  const result = authorizeAgentTaskExecution({
    taskType: "episode_subtitle_translation_create",
    agentId: "localization_manager",
    ownerApproved: true
  });

  assert.equal(result.allowed, true);
  assert.equal(
    result.taskType,
    "episode_subtitle_translation_create"
  );
  assert.equal(
    result.agentId,
    "localization_manager"
  );
  assert.equal(result.requiresOwnerApproval, true);
});

test("blocks subtitle translation in the runner when no cost ceiling exists", async () => {
  const { db, rows } = createDatabase();
  const created = await createSubtitleTranslationTask(db);

  let aiCalls = 0;

  const env = {
    DB: db,
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("AI execution must remain blocked.");
      }
    }
  };

  const result = await runAgentTask({
    db,
    env,
    taskId: created.task.id,
    agentId: "localization_manager"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.authorization.allowed, false);
  assert.equal(result.authorization.requiresOwnerApproval, true);
  assert.equal(result.task.status, "queued");
  assert.equal(rows.get(created.task.id).status, "queued");
  assert.equal(aiCalls, 0);
});

test("blocks subtitle translation when the configured ceiling exceeds one dollar", async () => {
  const { db, rows } = createDatabase();
  const created = await createSubtitleTranslationTask(db);

  let aiCalls = 0;

  const env = {
    DB: db,
    SUBTITLE_TRANSLATION_MAX_COST_USD: "1.01",
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("AI execution must remain blocked.");
      }
    }
  };

  const result = await runAgentTask({
    db,
    env,
    taskId: created.task.id,
    agentId: "localization_manager"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.task.status, "queued");
  assert.equal(rows.get(created.task.id).status, "queued");
  assert.equal(aiCalls, 0);
});

console.log("Agent Task Runner tests passed.");
console.log("Runtime owner approval checks completed.");
console.log("Subtitle translation runner gate verified.");
console.log("Missing and excessive cost ceilings are blocked.");
console.log("No paid AI services were used.");
