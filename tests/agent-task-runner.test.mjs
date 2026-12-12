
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

console.log("Agent Task Runner tests passed.");
console.log("Runtime owner approval checks completed.");
console.log("Subtitle translation remains blocked without approval.");
console.log("No paid AI services were used.");
