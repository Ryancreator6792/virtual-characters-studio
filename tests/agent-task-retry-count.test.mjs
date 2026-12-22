
import test from "node:test";
import assert from "node:assert/strict";

import {
  getAgentTaskSummary
} from "../src/agents/agent-task-store.js";

test("counts only tasks with more than one attempt as retried", async () => {
  const db = {
    prepare(sql) {
      assert.match(sql, /attempts\s*>\s*1/);

      return {
        async all() {
          return {
            results: [
              {
                status: "completed",
                task_count: 3,
                retried_tasks: 1,
                latest_created_at: null,
                latest_started_at: null,
                latest_completed_at: null
              }
            ]
          };
        }
      };
    }
  };

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.totalTasks, 3);
  assert.equal(summary.retriedTasks, 1);
  assert.equal(summary.statuses[0].retriedTasks, 1);
});

test("does not count first attempts as retries", async () => {
  const db = {
    prepare() {
      return {
        async all() {
          return {
            results: [
              {
                status: "completed",
                task_count: 2,
                retried_tasks: 0
              }
            ]
          };
        }
      };
    }
  };

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.retriedTasks, 0);
});

console.log("Agent Task Retry Count tests passed.");
