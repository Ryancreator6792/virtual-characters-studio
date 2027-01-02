
import test from "node:test";
import assert from "node:assert/strict";

import {
  getAgentTaskSummary
} from "../src/agents/agent-task-store.js";

import {
  runObserverChecks
} from "../src/agents/observer-checks.js";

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

function createObserverEnvironment(taskRows = []) {
  return {
    DB: {
      prepare(sql) {
        if (sql === "SELECT 1 AS ok") {
          return {
            async first() {
              return { ok: 1 };
            }
          };
        }

        return {
          async all() {
            return {
              results: taskRows
            };
          }
        };
      }
    },
    AI: {
      async run() {
        throw new Error(
          "Observer must not invoke AI."
        );
      }
    }
  };
}

test("uses the 24-hour queued task threshold", async () => {
  const { db, queries } = createDatabase();

  const summary = await getAgentTaskSummary({ db });

  assert.match(
    queries[0],
    /status = 'queued'/
  );

  assert.match(
    queries[0],
    /datetime\(created_at\)/
  );

  assert.match(
    queries[0],
    /-24 hours/
  );

  assert.equal(
    summary.thresholds.queuedHours,
    24
  );
});

test("uses the 30-minute processing task threshold", async () => {
  const { db, queries } = createDatabase();

  const summary = await getAgentTaskSummary({ db });

  assert.match(
    queries[0],
    /status = 'processing'/
  );

  assert.match(
    queries[0],
    /lease_expires_at IS NULL/
  );

  assert.match(
    queries[0],
    /datetime\(lease_expires_at\) <= datetime\('now'\)/
  );

  assert.match(
    queries[0],
    /heartbeat_at IS NULL/
  );

  assert.match(
    queries[0],
    /datetime\(heartbeat_at\)/
  );

  assert.match(
    queries[0],
    /-30 minutes/
  );

  assert.equal(
    summary.thresholds.processingMinutes,
    30
  );
});

test("does not classify completed or failed tasks as stale", async () => {
  const { db, queries } = createDatabase();

  await getAgentTaskSummary({ db });

  assert.match(
    queries[0],
    /status = 'queued'/
  );

  assert.match(
    queries[0],
    /status = 'processing'/
  );

  assert.match(
    queries[0],
    /ELSE 0/
  );
});

test("aggregates stale task counts from database results", async () => {
  const { db } = createDatabase([
    {
      status: "queued",
      task_count: 4,
      retried_tasks: 0,
      stale_tasks: 2,
      latest_created_at: "2026-12-01 10:00:00",
      latest_started_at: null,
      latest_completed_at: null
    },
    {
      status: "processing",
      task_count: 3,
      retried_tasks: 1,
      stale_tasks: 1,
      latest_created_at: "2026-12-02 10:00:00",
      latest_started_at: "2026-12-02 10:10:00",
      latest_completed_at: null
    },
    {
      status: "completed",
      task_count: 5,
      retried_tasks: 0,
      stale_tasks: 0,
      latest_created_at: "2026-12-02 11:00:00",
      latest_started_at: "2026-12-02 11:10:00",
      latest_completed_at: "2026-12-02 11:30:00"
    }
  ]);

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.totalTasks, 12);
  assert.equal(summary.staleTasks, 3);

  assert.equal(
    summary.statuses.find(
      item => item.status === "queued"
    ).staleTasks,
    2
  );

  assert.equal(
    summary.statuses.find(
      item => item.status === "processing"
    ).staleTasks,
    1
  );

  assert.equal(
    summary.statuses.find(
      item => item.status === "completed"
    ).staleTasks,
    0
  );
});

test("observer reports stale tasks and requires human review", async () => {
  const env = createObserverEnvironment([
    {
      status: "queued",
      task_count: 2,
      retried_tasks: 0,
      stale_tasks: 1,
      latest_created_at: "2026-12-01 10:00:00",
      latest_started_at: null,
      latest_completed_at: null
    },
    {
      status: "processing",
      task_count: 1,
      retried_tasks: 0,
      stale_tasks: 1,
      latest_created_at: "2026-12-02 10:00:00",
      latest_started_at: "2026-12-02 10:01:00",
      latest_completed_at: null
    }
  ]);

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.checks[2].status, "degraded");

  const finding = report.findings.find(
    item =>
      item.source === "agent_task_stale_tasks"
  );

  assert.ok(finding);
  assert.equal(finding.severity, "warning");
  assert.equal(finding.requiresHumanReview, true);

  assert.match(finding.description, /2 agent task/);
  assert.match(finding.description, /queued: 1/);
  assert.match(finding.description, /processing: 1/);
  assert.match(finding.description, /24 hours/);
  assert.match(finding.description, /30 minutes/);

  assert.deepEqual(report.actionsTaken, []);

  assert.equal(
    report.operations.taskQueue.staleTasks,
    2
  );

  assert.equal(
    report.operations.taskQueue.thresholds.queuedHours,
    24
  );

  assert.equal(
    report.operations.taskQueue.thresholds.processingMinutes,
    30
  );
});

test("observer does not modify or execute stale tasks", async () => {
  let aiCalls = 0;

  const env = createObserverEnvironment([
    {
      status: "queued",
      task_count: 1,
      retried_tasks: 0,
      stale_tasks: 1,
      latest_created_at: "2026-12-01 10:00:00",
      latest_started_at: null,
      latest_completed_at: null
    }
  ]);

  env.AI.run = async () => {
    aiCalls += 1;
  };

  const report = await runObserverChecks({ env });

  assert.equal(aiCalls, 0);
  assert.deepEqual(report.actionsTaken, []);
  assert.equal(report.operations.taskQueue.staleTasks, 1);
});

console.log("Agent Task Stale Detection tests passed.");
console.log("Queued threshold: 24 hours.");
console.log("Processing threshold: 30 minutes.");
console.log("Observer remains read-only and requires human review.");


test("aggregates lease-health stale reasons in the task summary", async () => {
  const { db, queries } = createDatabase([
    {
      status: "processing",
      task_count: 5,
      retried_tasks: 0,
      stale_tasks: 3,
      expired_lease_tasks: 1,
      missing_lease_metadata_tasks: 1,
      stale_heartbeat_tasks: 1,
      latest_created_at: "2027-01-02 09:00:00",
      latest_started_at: "2027-01-02 09:01:00",
      latest_completed_at: null
    }
  ]);

  const summary = await getAgentTaskSummary({ db });

  assert.match(queries[0], /expired_lease_tasks/i);
  assert.match(queries[0], /missing_lease_metadata_tasks/i);
  assert.match(queries[0], /stale_heartbeat_tasks/i);
  assert.equal(summary.staleTasks, 3);
  assert.equal(summary.expiredLeaseTasks, 1);
  assert.equal(summary.missingLeaseMetadataTasks, 1);
  assert.equal(summary.staleHeartbeatTasks, 1);
  assert.equal(summary.statuses[0].expiredLeaseTasks, 1);
  assert.equal(summary.statuses[0].missingLeaseMetadataTasks, 1);
  assert.equal(summary.statuses[0].staleHeartbeatTasks, 1);
});
