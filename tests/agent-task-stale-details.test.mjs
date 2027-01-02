
import test from "node:test";
import assert from "node:assert/strict";

import {
  getStaleAgentTaskDetails
} from "../src/agents/agent-task-store.js";

import {
  runObserverChecks
} from "../src/agents/observer-checks.js";

function createDetailsDatabase(rows = []) {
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

function createStaleObserverEnvironment({
  detailsRows = [],
  detailsQueryFails = false
} = {}) {
  const queries = [];
  let aiCallCount = 0;

  const env = {
    DB: {
      prepare(sql) {
        queries.push(sql);

        return {
          async first() {
            return { ok: 1 };
          },

          async all() {
            if (sql.includes("stale_since")) {
              if (detailsQueryFails) {
                throw new Error("Sensitive database details");
              }

              return {
                results: detailsRows
              };
            }

            return {
              results: [
                {
                  status: "queued",
                  task_count: 1,
                  retried_tasks: 0,
                  stale_tasks: 1,
                  latest_created_at: "2026-12-01 10:00:00",
                  latest_started_at: null,
                  latest_completed_at: null
                }
              ]
            };
          }
        };
      }
    },

    AI: {
      async run() {
        aiCallCount += 1;
        throw new Error("Observer must not invoke AI.");
      }
    }
  };

  return {
    env,
    queries,
    getAiCallCount: () => aiCallCount
  };
}

test("retrieves only safe stale task fields", async () => {
  const { db, queries } = createDetailsDatabase([
    {
      id: 12,
      agent_id: "scriptwriter",
      task_type: "story_draft",
      status: "queued",
      created_at: "2026-12-01 10:00:00",
      started_at: null,
      stale_since: "2026-12-01 10:00:00",
      lease_expires_at: null,
      heartbeat_at: null,
      stale_reason: "queued_age",
      input_data: "PRIVATE INPUT",
      output_data: "PRIVATE OUTPUT",
      error_message: "PRIVATE ERROR"
    }
  ]);

  const details = await getStaleAgentTaskDetails({ db });

  assert.equal(details.items.length, 1);
  assert.equal(details.totalCount, 1);
  assert.equal(details.returnedCount, 1);
  assert.equal(details.hasMore, false);

  assert.deepEqual(details.items[0], {
    taskId: 12,
    agentId: "scriptwriter",
    taskType: "story_draft",
    status: "queued",
    createdAt: "2026-12-01 10:00:00",
    startedAt: null,
    attempts: 0,
    recoveryState: "",
    nextAttemptAt: null,
    leaseGeneration: 0,
    leaseExpiresAt: null,
    heartbeatAt: null,
    staleReason: "queued_age",
    staleSince: "2026-12-01 10:00:00"
  });

  assert.equal(queries.length, 1);

  assert.match(queries[0], /FROM agent_tasks/);
  assert.match(queries[0], /id/);
  assert.match(queries[0], /agent_role AS agent_id/);
  assert.match(queries[0], /task_type/);
  assert.match(queries[0], /stale_since/);
  assert.match(queries[0], /recovery_state/);
  assert.match(queries[0], /next_attempt_at/);
  assert.match(queries[0], /lease_generation/);

  assert.doesNotMatch(queries[0], /lease_token/);
  assert.doesNotMatch(queries[0], /input_data/);
  assert.doesNotMatch(queries[0], /output_data/);
  assert.doesNotMatch(queries[0], /error_message/);

  assert.equal(
    JSON.stringify(details).includes("PRIVATE"),
    false
  );
});

test("uses the configured stale thresholds and safe result limit", async () => {
  const { db, queries } = createDetailsDatabase();

  await getStaleAgentTaskDetails({ db });

  const sql = queries[0];

  assert.match(sql, /-24 hours/);
  assert.match(sql, /-30 minutes/);
  assert.match(sql, /ORDER BY datetime\(stale_since\) ASC/);
  assert.match(sql, /LIMIT 50/);
});

test("reports complete stale count when detail rows exceed the safe limit", async () => {
  const rows = Array.from({ length: 50 }, (_, index) => ({
    id: index + 1,
    total_count: 73,
    agent_id: "scriptwriter",
    task_type: "draft",
    status: "queued",
    created_at: "2026-12-01 10:00:00",
    started_at: null,
    lease_expires_at: null,
    heartbeat_at: null,
    stale_reason: "queued_age",
    stale_since: "2026-12-01 10:00:00"
  }));
  const { db } = createDetailsDatabase(rows);
  const report = await getStaleAgentTaskDetails({ db });

  assert.equal(report.totalCount, 73);
  assert.equal(report.returnedCount, 50);
  assert.equal(report.items.length, 50);
  assert.equal(report.hasMore, true);
  assert.equal(report.limit, 50);
});

test("filters invalid IDs and unsupported task statuses", async () => {
  const { db } = createDetailsDatabase([
    {
      id: 0,
      agent_id: "scriptwriter",
      task_type: "draft",
      status: "queued",
      created_at: "2026-12-01",
      started_at: null,
      lease_expires_at: null,
      heartbeat_at: null,
      stale_reason: "queued_age",
      stale_since: "2026-12-01"
    },
    {
      id: 13,
      agent_id: "scriptwriter",
      task_type: "draft",
      status: "completed",
      created_at: "2026-12-01",
      started_at: null,
      stale_since: null
    },
    {
      id: 14,
      agent_id: "visual_director",
      task_type: "visual_plan",
      status: "processing",
      created_at: "2026-12-01",
      started_at: "2026-12-01 09:00:00",
      lease_expires_at: "2000-01-01 00:00:00",
      heartbeat_at: "2026-12-01 09:00:00",
      stale_reason: "expired_lease",
      stale_since: "2000-01-01 00:00:00"
    }
  ]);

  const details = await getStaleAgentTaskDetails({ db });

  assert.equal(details.items.length, 1);
  assert.equal(details.totalCount, 3);
  assert.equal(details.returnedCount, 1);
  assert.equal(details.items[0].taskId, 14);
  assert.equal(details.items[0].status, "processing");
});

test("normalizes and limits safe text fields", async () => {
  const { db } = createDetailsDatabase([
    {
      id: 15,
      agent_id: "  " + "a".repeat(150) + "  ",
      task_type: "b".repeat(150),
      status: "queued",
      created_at: "2026-12-01",
      started_at: null,
      lease_expires_at: null,
      heartbeat_at: null,
      stale_reason: "queued_age",
      stale_since: "2026-12-01"
    }
  ]);

  const details = await getStaleAgentTaskDetails({ db });

  assert.equal(details.items[0].agentId.length, 128);
  assert.equal(details.items[0].taskType.length, 128);
  assert.equal(details.items[0].agentId.startsWith(" "), false);
});

test("rejects missing database and hides database errors", async () => {
  await assert.rejects(
    () => getStaleAgentTaskDetails(),
    /Agent task database is unavailable/
  );

  await assert.rejects(
    () => getStaleAgentTaskDetails({ db: {} }),
    /Agent task database is unavailable/
  );

  const failingDb = {
    prepare() {
      return {
        async all() {
          throw new Error("PRIVATE DATABASE ERROR");
        }
      };
    }
  };

  await assert.rejects(
    () => getStaleAgentTaskDetails({ db: failingDb }),
    error => {
      assert.equal(
        error.message,
        "Stale agent task details query failed."
      );

      assert.equal(
        error.message.includes("PRIVATE DATABASE ERROR"),
        false
      );

      return true;
    }
  );
});

test("rejects an invalid stale task query result", async () => {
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
    () => getStaleAgentTaskDetails({ db }),
    /Invalid stale agent task query result/
  );
});

test("observer retrieves and reports safe stale task details", async () => {
  const { env, queries, getAiCallCount } =
    createStaleObserverEnvironment({
      detailsRows: [
        {
          id: 21,
          agent_id: "scriptwriter",
          task_type: "story_draft",
          status: "queued",
          created_at: "2026-12-01 10:00:00",
          started_at: null,
          lease_expires_at: null,
          heartbeat_at: null,
          stale_reason: "queued_age",
          stale_since: "2026-12-01 10:00:00",
          input_data: "PRIVATE INPUT",
          output_data: "PRIVATE OUTPUT",
          error_message: "PRIVATE ERROR"
        }
      ]
    });

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.mode, "read_only");
  assert.equal(report.checks[2].status, "degraded");

  assert.equal(report.operations.taskQueue.staleTasks, 1);
  assert.equal(
    report.operations.taskQueue.staleTaskDetails.length,
    1
  );

  assert.deepEqual(
    report.operations.taskQueue.staleTaskDetails[0],
    {
      taskId: 21,
      agentId: "scriptwriter",
      taskType: "story_draft",
      status: "queued",
      createdAt: "2026-12-01 10:00:00",
      startedAt: null,
      attempts: 0,
      recoveryState: "",
      nextAttemptAt: null,
      leaseGeneration: 0,
      leaseExpiresAt: null,
      heartbeatAt: null,
      staleReason: "queued_age",
      staleSince: "2026-12-01 10:00:00"
    }
  );

  assert.equal(
    JSON.stringify(report).includes("PRIVATE"),
    false
  );

  assert.equal(
    queries.filter(sql => sql.includes("stale_since")).length,
    1
  );

  assert.equal(getAiCallCount(), 0);
  assert.deepEqual(report.actionsTaken, []);
});

test("observer reports when stale task detail records are truncated", async () => {
  const detailsRows = Array.from({ length: 50 }, (_, index) => ({
    id: index + 1,
    total_count: 73,
    agent_id: "scriptwriter",
    task_type: "story_draft",
    status: "queued",
    created_at: "2026-12-01 10:00:00",
    started_at: null,
    lease_expires_at: null,
    heartbeat_at: null,
    stale_reason: "queued_age",
    stale_since: "2026-12-01 10:00:00"
  }));
  const { env } = createStaleObserverEnvironment({ detailsRows });
  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.operations.taskQueue.staleTaskDetails.length, 50);
  assert.deepEqual(report.operations.taskQueue.staleTaskDetailsCoverage, {
    totalCount: 73,
    returnedCount: 50,
    hasMore: true,
    limit: 50
  });

  const finding = report.findings.find(
    item => item.source === "agent_task_details_coverage"
  );
  assert.ok(finding);
  assert.equal(finding.severity, "info");
  assert.equal(finding.requiresHumanReview, false);
  assert.match(finding.description, /50 of 73 stale task detail record/);
  assert.match(finding.description, /aggregate stale task count remains complete/i);
  assert.deepEqual(report.actionsTaken, []);
});

test("observer keeps the summary when stale detail retrieval fails", async () => {
  const { env, getAiCallCount } =
    createStaleObserverEnvironment({
      detailsQueryFails: true
    });

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.operations.taskQueue.staleTasks, 1);
  assert.deepEqual(
    report.operations.taskQueue.staleTaskDetails,
    []
  );

  const finding = report.findings.find(
    item => item.source === "agent_task_details"
  );

  assert.ok(finding);
  assert.equal(finding.severity, "warning");
  assert.equal(finding.requiresHumanReview, true);

  assert.equal(
    JSON.stringify(report).includes("Sensitive database details"),
    false
  );

  assert.equal(getAiCallCount(), 0);
  assert.deepEqual(report.actionsTaken, []);
});

test("observer does not query stale details when no stale tasks exist", async () => {
  const queries = [];
  let aiCallCount = 0;

  const env = {
    DB: {
      prepare(sql) {
        queries.push(sql);

        return {
          async first() {
            return { ok: 1 };
          },

          async all() {
            return {
              results: [
                {
                  agent_id: "scriptwriter",
                  status: "completed",
                  task_count: 2,
                  retried_tasks: 0,
                  stale_tasks: 0,
                  latest_created_at: "2026-12-06 10:00:00",
                  latest_started_at: "2026-12-06 10:01:00",
                  latest_completed_at: "2026-12-06 10:02:00"
                }
              ]
            };
          }
        };
      }
    },

    AI: {
      async run() {
        aiCallCount += 1;
      }
    }
  };

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "healthy");
  assert.deepEqual(
    report.operations.taskQueue.staleTaskDetails,
    []
  );

  assert.equal(
    queries.some(sql => sql.includes("stale_since")),
    false
  );

  assert.equal(aiCallCount, 0);
  assert.deepEqual(report.actionsTaken, []);
});

console.log("Agent Task Stale Details tests passed.");
console.log("Sensitive task input, output and error fields are excluded.");
console.log("Observer remains read-only and does not invoke AI.");
