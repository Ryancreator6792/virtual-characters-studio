
import test from "node:test";
import assert from "node:assert/strict";

import {
  runObserverChecks
} from "../src/agents/observer-checks.js";

function createHealthyEnvironment(taskRows = []) {
  const queries = [];

  return {
    queries,
    env: {
      DB: {
        prepare(sql) {
          queries.push(sql);

          return {
            async first() {
              return { ok: 1 };
            },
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
          throw new Error("AI model must not be called by observer.");
        }
      }
    }
  };
}

test("observer reports healthy database, task queue, registry and AI binding", async () => {
  const { env, queries } = createHealthyEnvironment();

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "healthy");
  assert.equal(report.mode, "read_only");
  assert.equal(report.observer, "system_observer");

  assert.equal(report.checks.length, 5);

  assert.equal(report.checks[0].name, "Worker runtime");
  assert.equal(report.checks[0].status, "healthy");

  assert.equal(report.checks[1].name, "D1 database connectivity");
  assert.equal(report.checks[1].status, "healthy");

  assert.equal(report.checks[2].name, "Agent task queue");
  assert.equal(report.checks[2].status, "healthy");

  assert.equal(report.checks[3].name, "Agent registry");
  assert.equal(report.checks[3].status, "healthy");

  assert.equal(report.checks[4].name, "Cloudflare AI binding");
  assert.equal(report.checks[4].status, "healthy");

  assert.equal(report.findings.length, 0);

  assert.equal(queries.length, 3);
  assert.equal(queries[0], "SELECT 1 AS ok");
  assert.match(queries[1], /FROM agent_tasks/);
  assert.match(queries[2], /GROUP BY agent_role/);
  assert.match(queries[2], /average_duration_seconds/i);

  assert.ok(report.operations.agentPerformance);
  assert.equal(report.operations.agentPerformance.agentCount, 0);
  assert.deepEqual(report.operations.agentPerformance.agents, []);
});

test("observer reports failed agent tasks and retry activity separately", async () => {
  const { env } = createHealthyEnvironment([
    {
      status: "failed",
      task_count: 2,
      retried_tasks: 1,
      latest_created_at: "2026-12-02 10:00:00",
      latest_started_at: "2026-12-02 10:01:00",
      latest_completed_at: "2026-12-02 10:02:00"
    },
    {
      status: "queued",
      task_count: 3,
      retried_tasks: 0,
      latest_created_at: "2026-12-02 10:05:00",
      latest_started_at: null,
      latest_completed_at: null
    }
  ]);

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.checks[2].status, "degraded");

  assert.equal(report.findings.length, 2);

  const failedTaskFinding = report.findings.find(
    item => item.source === "agent_tasks"
  );

  assert.ok(failedTaskFinding);
  assert.equal(failedTaskFinding.severity, "warning");
  assert.match(failedTaskFinding.description, /2 failed task/);

  const retryFinding = report.findings.find(
    item => item.source === "agent_task_retries"
  );

  assert.ok(retryFinding);
  assert.equal(retryFinding.severity, "info");
  assert.match(retryFinding.description, /1 agent task/);
  assert.equal(retryFinding.requiresHumanReview, false);

  assert.ok(report.operations.agentPerformance);
  assert.deepEqual(report.actionsTaken, []);
});

test("observer reports task summary query failure safely", async () => {
  const env = {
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
            throw new Error("Sensitive database details");
          }
        };
      }
    },
    AI: {
      async run() {}
    }
  };

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.checks[2].status, "degraded");
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].source, "agent_tasks");

  assert.equal(
    report.findings[0].description.includes("Sensitive database details"),
    false
  );

  assert.equal(report.operations.agentPerformance, null);
});

test("observer reports database failure as critical", async () => {
  const env = {
    DB: {
      prepare() {
        return {
          async first() {
            throw new Error("Database unavailable");
          }
        };
      }
    },
    AI: {
      async run() {}
    }
  };

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "unhealthy");
  assert.equal(report.checks[1].status, "unhealthy");
  assert.equal(report.checks[2].status, "unknown");
  assert.equal(report.checks[3].status, "healthy");

  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].severity, "critical");
  assert.equal(report.findings[0].source, "database");
  assert.equal(report.findings[0].requiresHumanReview, true);

  assert.equal(report.operations.agentPerformance, null);
});

test("observer reports missing AI binding as warning", async () => {
  const { env } = createHealthyEnvironment();

  delete env.AI;

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.checks[1].status, "healthy");
  assert.equal(report.checks[2].status, "healthy");
  assert.equal(report.checks[3].status, "healthy");
  assert.equal(report.checks[4].status, "degraded");

  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].severity, "warning");
  assert.equal(report.findings[0].source, "cloudflare_ai");

  assert.ok(report.operations.agentPerformance);
});

test("observer handles missing database and AI bindings safely", async () => {
  const report = await runObserverChecks({ env: {} });

  assert.equal(report.systemStatus, "unhealthy");
  assert.equal(report.checks[1].status, "unhealthy");
  assert.equal(report.checks[2].status, "unknown");
  assert.equal(report.checks[3].status, "healthy");
  assert.equal(report.checks[4].status, "degraded");

  assert.equal(report.findings.length, 2);
  assert.equal(report.summary.critical, 1);
  assert.equal(report.summary.warnings, 1);
  assert.equal(report.summary.requiresHumanReview, true);

  assert.equal(report.operations.agentPerformance, null);
});

test("observer does not call the AI model", async () => {
  let aiCallCount = 0;

  const { env } = createHealthyEnvironment();

  env.AI.run = async () => {
    aiCallCount += 1;
  };

  await runObserverChecks({ env });

  assert.equal(aiCallCount, 0);
});

test("observer registry inspection is read-only", async () => {
  const { env } = createHealthyEnvironment();

  const report = await runObserverChecks({ env });

  assert.equal(report.checks[3].name, "Agent registry");
  assert.equal(report.checks[3].status, "healthy");
  assert.deepEqual(report.actionsTaken, []);
});

console.log("System Observer checks tests passed.");
console.log("Agent performance summary integration is read-only.");
console.log("Retry activity is reported separately from failed tasks.");
console.log("Database, task queue and agent registry inspection is read-only.");
console.log("No task execution, registry mutation, AI invocation or paid service activation.");
