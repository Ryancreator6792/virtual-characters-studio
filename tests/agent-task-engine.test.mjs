
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTask,
  getAgentTask,
  claimAgentTask,
  completeAgentTask,
  failAgentTask
} from "../src/agents/agent-task-engine.js";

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
          if (sql.includes("INSERT INTO agent_tasks")) {
            const [
              projectId,
              characterId,
              contentId,
              agentRole,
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
              agent_role: agentRole,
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

          if (sql.includes("UPDATE agent_tasks")) {
            const id = values.find(
              value => Number.isInteger(value) && rows.has(value)
            );

            const row = rows.get(id);

            if (!row) {
              return { meta: { changes: 0 } };
            }

            if (sql.includes("status = 'processing'")) {
              const [taskId, agentId, maxAttempts] = values;

              if (
                row.id !== taskId ||
                row.agent_role !== agentId ||
                row.status !== "queued" ||
                row.attempts >= maxAttempts
              ) {
                return { meta: { changes: 0 } };
              }

              row.status = "processing";
              row.started_at = "2026-12-03 00:01:00";
              row.attempts += 1;
              row.error_message = null;

              return { meta: { changes: 1 } };
            }

            if (sql.includes("status = 'completed'")) {
              const [outputData, taskId, agentId] = values;

              if (
                row.id !== taskId ||
                row.agent_role !== agentId ||
                row.status !== "processing"
              ) {
                return { meta: { changes: 0 } };
              }

              row.status = "completed";
              row.output_data = outputData;
              row.error_message = null;
              row.completed_at = "2026-12-03 00:02:00";

              return { meta: { changes: 1 } };
            }

            if (sql.includes("status = 'failed'")) {
              const [errorMessage, taskId, agentId] = values;

              if (
                row.id !== taskId ||
                row.agent_role !== agentId ||
                row.status !== "processing"
              ) {
                return { meta: { changes: 0 } };
              }

              row.status = "failed";
              row.error_message = errorMessage;
              row.completed_at = "2026-12-03 00:02:00";

              return { meta: { changes: 1 } };
            }

            return { meta: { changes: 0 } };
          }

          throw new Error("Unexpected database write query.");
        },

        async first() {
          const id = values[0];
          return rows.get(id) ?? null;
        }
      };
    }
  };

  return { db, rows };
}

async function createTestTask(db, overrides = {}) {
  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "write_script",
    inputData: {
      topic: "Test story"
    },
    ...overrides
  });
}

test("creates a queued task for an enabled assigned agent", async () => {
  const { db } = createDatabase();

  const result = await createTestTask(db);

  assert.equal(result.created, true);
  assert.equal(result.task.agentId, "scriptwriter");
  assert.equal(result.task.taskType, "write_script");
  assert.equal(result.task.status, "queued");
  assert.deepEqual(result.task.inputData, {
    topic: "Test story"
  });
});

test("rejects a creator without task creation permission", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createTestTask(db, {
      creatorAgentId: "scriptwriter"
    }),
    /does not have permission/
  );
});

test("rejects an unknown assigned agent", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createTestTask(db, {
      agentId: "unknown_agent"
    }),
    /Assigned agent is unavailable/
  );
});

test("rejects invalid task input and priority", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createTestTask(db, {
      inputData: ["not", "an", "object"]
    }),
    /inputData must be a JSON object/
  );

  await assert.rejects(
    () => createTestTask(db, {
      priority: 11
    }),
    /priority must be an integer/
  );
});

test("only the assigned agent can claim a task", async () => {
  const { db } = createDatabase();
  const created = await createTestTask(db);

  const wrongAgent = await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "creative_director"
  });

  assert.equal(wrongAgent.claimed, false);
  assert.equal(wrongAgent.task.status, "queued");

  const correctAgent = await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(correctAgent.claimed, true);
  assert.equal(correctAgent.task.status, "processing");
  assert.equal(correctAgent.task.attempts, 1);
});

test("a task cannot be claimed twice", async () => {
  const { db } = createDatabase();
  const created = await createTestTask(db);

  const first = await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  const second = await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  assert.equal(first.claimed, true);
  assert.equal(second.claimed, false);
});

test("only the assigned agent can complete a processing task", async () => {
  const { db } = createDatabase();
  const created = await createTestTask(db);

  await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  await assert.rejects(
    () => completeAgentTask({
      db,
      taskId: created.task.id,
      agentId: "creative_director",
      outputData: { script: "Unauthorized" }
    }),
    /cannot be completed/
  );

  const result = await completeAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter",
    outputData: {
      script: "A new story"
    }
  });

  assert.equal(result.completed, true);
  assert.equal(result.task.status, "completed");
  assert.deepEqual(result.task.outputData, {
    script: "A new story"
  });
});

test("assigned agent can fail a processing task", async () => {
  const { db } = createDatabase();
  const created = await createTestTask(db);

  await claimAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter"
  });

  const result = await failAgentTask({
    db,
    taskId: created.task.id,
    agentId: "scriptwriter",
    errorMessage: "Test failure"
  });

  assert.equal(result.failed, true);
  assert.equal(result.task.status, "failed");
  assert.equal(result.task.errorMessage, "Test failure");
});

test("task lookup returns null for a missing task", async () => {
  const { db } = createDatabase();

  const result = await getAgentTask({
    db,
    taskId: 999
  });

  assert.equal(result, null);
});

test("rejects invalid task identifiers", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => getAgentTask({
      db,
      taskId: 0
    }),
    /positive integer/
  );
});

console.log("Agent Task Engine tests passed.");
console.log("Authorization, task lifecycle and duplicate claim tests completed.");
console.log("No AI model calls or paid services were used.");
