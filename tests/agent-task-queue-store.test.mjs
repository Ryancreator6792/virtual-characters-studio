import test from "node:test";
import assert from "node:assert/strict";

import {
  getPrioritizedAgentTaskQueue
} from "../src/agents/agent-task-queue-store.js";

function createMockDb({
  results = [],
  error = null,
  malformedResult = false
} = {}) {
  const calls = {
    sql: null,
    values: [],
    allCalled: false
  };

  const db = {
    prepare(sql) {
      calls.sql = sql;

      return {
        bind(...values) {
          calls.values = values;

          return {
            async all() {
              calls.allCalled = true;

              if (error) {
                throw error;
              }

              if (malformedResult) {
                return { invalid: true };
              }

              return { results };
            }
          };
        }
      };
    }
  };

  return { db, calls };
}

function sampleTasks() {
  return [
    {
      id: 2,
      agent_id: "visual_director",
      task_type: "prepare_visuals",
      status: "queued",
      priority: 10,
      attempts: 2,
      created_at: "2026-12-02 10:00:00",
      total_queued_tasks: 3,
      unattributed_queued_tasks: 0
    },
    {
      id: 1,
      agent_id: "marketing_manager",
      task_type: "prepare_campaign",
      status: "queued",
      priority: 8,
      attempts: 1,
      created_at: "2026-12-01 09:00:00",
      total_queued_tasks: 3,
      unattributed_queued_tasks: 0
    },
    {
      id: 3,
      agent_id: "scriptwriter",
      task_type: "write_scene",
      status: "queued",
      priority: 8,
      attempts: 1,
      created_at: "2026-12-01 10:00:00",
      input_data: "PRIVATE INPUT",
      output_data: "PRIVATE OUTPUT",
      error_message: "PRIVATE ERROR",
      total_queued_tasks: 3,
      unattributed_queued_tasks: 0
    }
  ];
}

test("rejects a missing database", async () => {
  await assert.rejects(
    () => getPrioritizedAgentTaskQueue(),
    /database is unavailable/
  );
});

test("rejects a database without prepare", async () => {
  await assert.rejects(
    () => getPrioritizedAgentTaskQueue({
      db: {}
    }),
    /database is unavailable/
  );
});

test("uses the default queue limit of 20", async () => {
  const { db, calls } = createMockDb();

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(report.limit, 20);
  assert.deepEqual(calls.values, [20]);
});

test("accepts a custom valid limit", async () => {
  const { db, calls } = createMockDb();

  const report = await getPrioritizedAgentTaskQueue({
    db,
    limit: 12
  });

  assert.equal(report.limit, 12);
  assert.deepEqual(calls.values, [12]);
});

test("accepts the maximum limit of 50", async () => {
  const { db, calls } = createMockDb();

  const report = await getPrioritizedAgentTaskQueue({
    db,
    limit: 50
  });

  assert.equal(report.limit, 50);
  assert.deepEqual(calls.values, [50]);
});

test("rejects invalid queue limits", async () => {
  const invalidLimits = [
    0,
    -1,
    51,
    1.5,
    NaN,
    Infinity,
    "invalid"
  ];

  for (const limit of invalidLimits) {
    const { db } = createMockDb();

    await assert.rejects(
      () => getPrioritizedAgentTaskQueue({
        db,
        limit
      }),
      /valid positive integer/
    );
  }
});

test("uses a parameterized query and deterministic sorting", async () => {
  const { db, calls } = createMockDb();

  await getPrioritizedAgentTaskQueue({ db });

  assert.match(calls.sql, /WHERE status = 'queued'/);
  assert.match(calls.sql, /COUNT\(\*\) OVER\(\) AS total_queued_tasks/i);
  assert.match(calls.sql, /unattributed_queued_tasks/i);
  assert.match(calls.sql, /TRIM\(COALESCE\(agent_role, ''\)\)/i);
  assert.match(calls.sql, /ORDER BY/i);
  assert.match(calls.sql, /priority DESC/i);
  assert.match(calls.sql, /datetime\(created_at\) ASC/i);
  assert.match(calls.sql, /id ASC/i);
  assert.match(calls.sql, /LIMIT \?/i);

  assert.doesNotMatch(
    calls.sql,
    /input_data|output_data|error_message/i
  );

  assert.deepEqual(calls.values, [20]);
  assert.equal(calls.allCalled, true);
});

test("returns tasks in the database priority order", async () => {
  const { db } = createMockDb({
    results: sampleTasks()
  });

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.deepEqual(
    report.tasks.map(task => task.taskId),
    [2, 1, 3]
  );
});

test("preserves priority and task metadata", async () => {
  const { db } = createMockDb({
    results: sampleTasks()
  });

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(report.returnedTasks, 3);
  assert.equal(report.totalQueuedTasks, 3);
  assert.equal(report.unattributedQueuedTasks, 0);
  assert.equal(report.queuedTasksWithNonemptyRole, 3);
  assert.equal(report.tasks[0].agentId, "visual_director");
  assert.equal(report.tasks[0].taskType, "prepare_visuals");
  assert.equal(report.tasks[0].priority, 10);
  assert.equal(report.tasks[0].attempts, 2);
  assert.equal(report.tasks[0].status, "queued");
});

test("filters invalid and non-queued records", async () => {
  const { db } = createMockDb({
    results: [
      {
        id: 1,
        agent_id: "scriptwriter",
        task_type: "write",
        status: "queued",
        priority: 5,
        attempts: 1,
        total_queued_tasks: 3,
        unattributed_queued_tasks: 1
      },
      {
        id: 2,
        agent_id: "scriptwriter",
        task_type: "write",
        status: "completed",
        priority: 9,
        attempts: 1,
        total_queued_tasks: 3,
        unattributed_queued_tasks: 1
      },
      {
        id: 0,
        agent_id: "scriptwriter",
        task_type: "write",
        status: "queued",
        priority: 5,
        attempts: 1,
        total_queued_tasks: 3,
        unattributed_queued_tasks: 1
      },
      {
        id: 3,
        agent_id: "",
        task_type: "write",
        status: "queued",
        priority: 5,
        attempts: 1,
        total_queued_tasks: 3,
        unattributed_queued_tasks: 1
      }
    ]
  });

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(report.totalQueuedTasks, 3);
  assert.equal(report.unattributedQueuedTasks, 1);
  assert.equal(report.queuedTasksWithNonemptyRole, 2);
  assert.equal(report.returnedTasks, 1);
  assert.equal(report.tasks[0].taskId, 1);
});

test("normalizes invalid priorities to 5", async () => {
  const invalidPriorities = [
    0,
    11,
    -2,
    2.5,
    "invalid"
  ];

  const results = invalidPriorities.map((priority, index) => ({
    id: index + 1,
    agent_id: "scriptwriter",
    task_type: "write",
    status: "queued",
    priority,
    attempts: 1
  }));

  const { db } = createMockDb({ results });

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.deepEqual(
    report.tasks.map(task => task.priority),
    [5, 5, 5, 5, 5]
  );
});

test("normalizes invalid counters safely", async () => {
  const { db } = createMockDb({
    results: [
      {
        id: 1,
        agent_id: "scriptwriter",
        task_type: "write",
        status: "queued",
        priority: 7,
        attempts: -5
      }
    ]
  });

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(report.tasks[0].attempts, 0);
});

test("does not expose private task data", async () => {
  const { db } = createMockDb({
    results: sampleTasks()
  });

  const report = await getPrioritizedAgentTaskQueue({ db });
  const serialized = JSON.stringify(report);

  assert.doesNotMatch(serialized, /input_data/i);
  assert.doesNotMatch(serialized, /output_data/i);
  assert.doesNotMatch(serialized, /error_message/i);
  assert.doesNotMatch(serialized, /PRIVATE INPUT/);
  assert.doesNotMatch(serialized, /PRIVATE OUTPUT/);
  assert.doesNotMatch(serialized, /PRIVATE ERROR/);
});

test("declares deterministic read-only queue policy", async () => {
  const { db } = createMockDb();

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(report.policy.type, "deterministic");
  assert.equal(report.policy.primary, "priority_descending");
  assert.equal(report.policy.secondary, "created_at_ascending");
  assert.equal(report.policy.tertiary, "task_id_ascending");
  assert.equal(report.policy.automaticExecution, false);
  assert.equal(report.policy.automaticPriorityChanges, false);
});

test("returns a valid generation timestamp", async () => {
  const { db } = createMockDb();

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(
    Number.isNaN(Date.parse(report.generatedAt)),
    false
  );
});

test("returns an empty queue when no queued tasks exist", async () => {
  const { db } = createMockDb();

  const report = await getPrioritizedAgentTaskQueue({ db });

  assert.equal(report.returnedTasks, 0);
  assert.equal(report.totalQueuedTasks, 0);
  assert.equal(report.unattributedQueuedTasks, 0);
  assert.equal(report.queuedTasksWithNonemptyRole, 0);
  assert.deepEqual(report.tasks, []);
});

test("does not leak database error details", async () => {
  const { db } = createMockDb({
    error: new Error("SECRET_DATABASE_INTERNAL_DETAILS")
  });

  await assert.rejects(
    () => getPrioritizedAgentTaskQueue({ db }),
    error => {
      assert.equal(
        error.message,
        "Prioritized agent task queue query failed."
      );

      assert.doesNotMatch(
        error.message,
        /SECRET_DATABASE_INTERNAL_DETAILS/
      );

      return true;
    }
  );
});

test("rejects malformed database results", async () => {
  const { db } = createMockDb({
    malformedResult: true
  });

  await assert.rejects(
    () => getPrioritizedAgentTaskQueue({ db }),
    /Invalid prioritized agent task queue result/
  );
});

test("reports complete queue counts even when the returned page is limited", async () => {
  const { db } = createMockDb({
    results: [
      {
        id: 11,
        agent_id: "scriptwriter",
        task_type: "write_scene",
        status: "queued",
        priority: 10,
        attempts: 1,
        total_queued_tasks: 4,
        unattributed_queued_tasks: 2
      }
    ]
  });

  const report = await getPrioritizedAgentTaskQueue({ db, limit: 1 });

  assert.equal(report.limit, 1);
  assert.equal(report.totalQueuedTasks, 4);
  assert.equal(report.unattributedQueuedTasks, 2);
  assert.equal(report.queuedTasksWithNonemptyRole, 2);
  assert.equal(report.returnedTasks, 1);
  assert.equal(report.tasks[0].taskId, 11);
});
