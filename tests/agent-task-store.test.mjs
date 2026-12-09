
import test from "node:test";
import assert from "node:assert/strict";

import {
  getAgentTaskSummary,
  getAgentTaskHistory
} from "../src/agents/agent-task-store.js";

function createDatabase(rows = []) {
  const queries = [];
  const bindings = [];

  return {
    queries,
    bindings,
    db: {
      prepare(sql) {
        queries.push(sql);

        return {
          values: [],

          bind(...values) {
            this.values = values;
            bindings.push(values);
            return this;
          },

          async all() {
            return {
              results: rows
            };
          }
        };
      }
    }
  };
}

test("returns an empty summary when no agent tasks exist", async () => {
  const { db, queries } = createDatabase();

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.totalTasks, 0);
  assert.equal(summary.retriedTasks, 0);
  assert.deepEqual(summary.statuses, []);
  assert.equal(summary.latestCreatedAt, null);
  assert.equal(summary.latestStartedAt, null);
  assert.equal(summary.latestCompletedAt, null);

  assert.equal(queries.length, 1);
  assert.match(queries[0], /FROM agent_tasks/);
  assert.match(queries[0], /GROUP BY status/);
});

test("summarizes task counts and retry counts", async () => {
  const { db } = createDatabase([
    {
      status: "queued",
      task_count: 3,
      retried_tasks: 1,
      latest_created_at: "2026-12-02 10:00:00",
      latest_started_at: null,
      latest_completed_at: null
    },
    {
      status: "completed",
      task_count: 5,
      retried_tasks: 2,
      latest_created_at: "2026-12-02 11:00:00",
      latest_started_at: "2026-12-02 11:10:00",
      latest_completed_at: "2026-12-02 11:30:00"
    }
  ]);

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.totalTasks, 8);
  assert.equal(summary.retriedTasks, 3);
  assert.equal(summary.statuses.length, 2);

  assert.equal(summary.statuses[0].status, "queued");
  assert.equal(summary.statuses[0].taskCount, 3);

  assert.equal(summary.statuses[1].status, "completed");
  assert.equal(summary.statuses[1].taskCount, 5);

  assert.equal(
    summary.latestCreatedAt,
    "2026-12-02 11:00:00"
  );

  assert.equal(
    summary.latestStartedAt,
    "2026-12-02 11:10:00"
  );

  assert.equal(
    summary.latestCompletedAt,
    "2026-12-02 11:30:00"
  );
});

test("normalizes invalid numeric values safely", async () => {
  const { db } = createDatabase([
    {
      status: "failed",
      task_count: -5,
      retried_tasks: "invalid",
      latest_created_at: 123,
      latest_started_at: null,
      latest_completed_at: ""
    }
  ]);

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.totalTasks, 0);
  assert.equal(summary.retriedTasks, 0);
  assert.equal(summary.statuses[0].taskCount, 0);
  assert.equal(summary.statuses[0].retriedTasks, 0);
  assert.equal(summary.statuses[0].latestCreatedAt, null);
  assert.equal(summary.latestCompletedAt, null);
});

test("limits status text length", async () => {
  const { db } = createDatabase([
    {
      status: "x".repeat(100),
      task_count: 1,
      retried_tasks: 0
    }
  ]);

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.statuses[0].status.length, 50);
});

test("rejects a missing database", async () => {
  await assert.rejects(
    () => getAgentTaskSummary(),
    /Agent task database is unavailable/
  );

  await assert.rejects(
    () => getAgentTaskSummary({ db: {} }),
    /Agent task database is unavailable/
  );
});

test("hides raw database errors", async () => {
  const db = {
    prepare() {
      return {
        async all() {
          throw new Error("Sensitive database details");
        }
      };
    }
  };

  await assert.rejects(
    () => getAgentTaskSummary({ db }),
    error => {
      assert.equal(
        error.message,
        "Agent task summary query failed."
      );

      assert.equal(
        error.message.includes("Sensitive database details"),
        false
      );

      return true;
    }
  );
});

test("rejects an invalid database result", async () => {
  const db = {
    prepare() {
      return {
        async all() {
          return {};
        }
      };
    }
  };

  await assert.rejects(
    () => getAgentTaskSummary({ db }),
    /Invalid agent task query result/
  );
});

test("returns an empty task history", async () => {
  const { db, queries, bindings } = createDatabase();

  const tasks = await getAgentTaskHistory({ db });

  assert.deepEqual(tasks, []);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /FROM agent_tasks/);
  assert.match(queries[0], /ORDER BY id DESC/);
  assert.match(queries[0], /LIMIT \?/);
  assert.deepEqual(bindings, [[20]]);
});

test("returns safe task history fields", async () => {
  const { db } = createDatabase([
    {
      id: 7,
      project_id: 1,
      character_id: 2,
      content_id: 3,
      agent_id: "visual_director",
      task_type: "episode_visual_execution_plan_create",
      status: "completed",
      priority: 8,
      attempts: 1,
      created_at: "2026-12-05 10:00:00",
      started_at: "2026-12-05 10:01:00",
      completed_at: "2026-12-05 10:02:00",
      input_data: "PRIVATE INPUT",
      output_data: "PRIVATE OUTPUT",
      error_message: "PRIVATE ERROR"
    }
  ]);

  const tasks = await getAgentTaskHistory({
    db,
    limit: 10
  });

  assert.equal(tasks.length, 1);
  assert.deepEqual(tasks[0], {
    taskId: 7,
    projectId: 1,
    characterId: 2,
    contentId: 3,
    agentId: "visual_director",
    taskType: "episode_visual_execution_plan_create",
    status: "completed",
    priority: 8,
    attempts: 1,
    createdAt: "2026-12-05 10:00:00",
    startedAt: "2026-12-05 10:01:00",
    completedAt: "2026-12-05 10:02:00"
  });

  assert.equal(
    JSON.stringify(tasks).includes("PRIVATE INPUT"),
    false
  );

  assert.equal(
    JSON.stringify(tasks).includes("PRIVATE OUTPUT"),
    false
  );

  assert.equal(
    JSON.stringify(tasks).includes("PRIVATE ERROR"),
    false
  );
});

test("uses the requested history limit safely", async () => {
  const { db, bindings } = createDatabase();

  await getAgentTaskHistory({
    db,
    limit: 35
  });

  assert.deepEqual(bindings, [[35]]);
});

test("rejects invalid task history limits", async () => {
  const { db, queries } = createDatabase();

  for (const limit of [0, -1, 51, 1.5, "invalid"]) {
    await assert.rejects(
      () => getAgentTaskHistory({ db, limit }),
      /Task history limit must be an integer from 1 to 50/
    );
  }

  assert.equal(queries.length, 0);
});

test("rejects a missing history database", async () => {
  await assert.rejects(
    () => getAgentTaskHistory(),
    /Agent task database is unavailable/
  );

  await assert.rejects(
    () => getAgentTaskHistory({ db: {} }),
    /Agent task database is unavailable/
  );
});

test("hides raw task history database errors", async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return this;
        },

        async all() {
          throw new Error("PRIVATE DATABASE DETAILS");
        }
      };
    }
  };

  await assert.rejects(
    () => getAgentTaskHistory({ db }),
    error => {
      assert.equal(
        error.message,
        "Agent task history query failed."
      );

      assert.equal(
        error.message.includes("PRIVATE DATABASE DETAILS"),
        false
      );

      return true;
    }
  );
});

test("rejects an invalid task history query result", async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return this;
        },

        async all() {
          return {};
        }
      };
    }
  };

  await assert.rejects(
    () => getAgentTaskHistory({ db }),
    /Invalid agent task history result/
  );
});

test("filters malformed task history rows", async () => {
  const { db } = createDatabase([
    {
      id: 0,
      agent_id: "scriptwriter",
      task_type: "episode_outline_draft"
    },
    {
      id: 8,
      agent_id: "",
      task_type: "episode_outline_draft"
    },
    {
      id: 9,
      agent_id: "scriptwriter",
      task_type: ""
    },
    {
      id: 10,
      agent_id: "scriptwriter",
      task_type: "episode_outline_draft",
      status: "completed"
    }
  ]);

  const tasks = await getAgentTaskHistory({ db });

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].taskId, 10);
});

console.log("Agent Task Store tests passed.");
console.log("Task history is read-only.");
console.log("Private task input and output are not exposed.");
console.log("No task creation, execution, or deletion.");
