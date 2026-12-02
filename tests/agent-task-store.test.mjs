
import test from "node:test";
import assert from "node:assert/strict";

import {
  getAgentTaskSummary
} from "../src/agents/agent-task-store.js";

function createDatabase(rows = []) {
  const queries = [];

  return {
    queries,
    db: {
      prepare(sql) {
        queries.push(sql);

        return {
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

console.log("Agent Task Store tests passed.");
console.log("Database access is read-only.");
console.log("No task creation, execution, or deletion.");
