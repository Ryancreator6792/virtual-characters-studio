
import test from "node:test";
import assert from "node:assert/strict";

import {
  runObserverChecks
} from "../src/agents/observer-checks.js";

function createHealthyEnvironment(
  taskRows = [],
  performanceRows = []
) {
  const queries = [];
  let aiCallCount = 0;

  return {
    queries,
    get aiCallCount() {
      return aiCallCount;
    },
    env: {
      DB: {
        prepare(sql) {
          queries.push(sql);

          return {
            async first() {
              return { ok: 1 };
            },

            async all() {
              if (/GROUP BY status, agent_role/i.test(sql)) {
                if (taskRows.length > 0) {
                  return { results: taskRows };
                }

                const combinedRows = performanceRows.flatMap(agent => {
                  const groups = [
                    ["completed", "completed_tasks"],
                    ["failed", "failed_tasks"],
                    ["queued", "queued_tasks"],
                    ["processing", "processing_tasks"]
                  ];

                  return groups
                    .filter(([, key]) => Number(agent[key] || 0) > 0)
                    .map(([status, key]) => {
                      const count = Number(agent[key] || 0);
                      const resolved = Number(agent.completed_tasks || 0) +
                        Number(agent.failed_tasks || 0);
                      return {
                        status,
                        agent_id: agent.agent_id,
                        task_count: count,
                        retried_tasks: status === "completed"
                          ? Number(agent.retried_tasks || 0) : 0,
                        stale_tasks: status === "queued" || status === "processing"
                          ? Number(agent.stale_tasks || 0) : 0,
                        latest_created_at: agent.latest_created_at,
                        latest_started_at: null,
                        latest_completed_at: agent.latest_completed_at,
                        completed_tasks: status === "completed" ? count : 0,
                        failed_tasks: status === "failed" ? count : 0,
                        queued_tasks: status === "queued" ? count : 0,
                        processing_tasks: status === "processing" ? count : 0,
                        duration_total_seconds: status === "completed" || status === "failed"
                          ? Number(agent.average_duration_seconds || 0) * resolved : 0,
                        duration_sample_count: status === "completed" || status === "failed"
                          ? resolved : 0
                      };
                    });
                });

                return { results: combinedRows };
              }

              return {
                results: taskRows
              };
            }
          };
        }
      },

      AI: {
        async run() {
          aiCallCount += 1;
          throw new Error(
            "AI model must not be called by observer."
          );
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

  assert.equal(queries.length, 2);
  assert.equal(queries[0], "SELECT 1 AS ok");
  assert.match(queries[1], /FROM agent_tasks/);
  assert.match(queries[1], /GROUP BY status, agent_role/);
  assert.match(queries[1], /duration_total_seconds/i);

  assert.ok(report.operations.agentPerformance);
  assert.equal(report.operations.agentPerformance.agentCount, 0);
  assert.deepEqual(report.operations.agentPerformance.agents, []);

  assert.ok(report.operations.agentEvaluation);
  assert.equal(
    report.operations.agentEvaluation.summary.totalAgents,
    0
  );
  assert.deepEqual(
    report.operations.agentEvaluation.rankings,
    []
  );
});

test("observer evaluates agent rankings and flags agents requiring review", async () => {
  const performanceRows = [
    {
      agent_id: "creative_director",
      total_tasks: 5,
      completed_tasks: 5,
      failed_tasks: 0,
      queued_tasks: 0,
      processing_tasks: 0,
      retried_tasks: 0,
      stale_tasks: 0,
      average_duration_seconds: 120,
      latest_created_at: "2026-12-06 10:00:00",
      latest_completed_at: "2026-12-06 10:02:00"
    },
    {
      agent_id: "scriptwriter",
      total_tasks: 5,
      completed_tasks: 3,
      failed_tasks: 2,
      queued_tasks: 0,
      processing_tasks: 0,
      retried_tasks: 0,
      stale_tasks: 0,
      average_duration_seconds: 180,
      latest_created_at: "2026-12-06 11:00:00",
      latest_completed_at: "2026-12-06 11:03:00"
    }
  ];

  const { env } = createHealthyEnvironment(
    [],
    performanceRows
  );

  const report = await runObserverChecks({ env });

  const evaluation = report.operations.agentEvaluation;

  assert.ok(evaluation);
  assert.equal(evaluation.mode, "read_only");
  assert.equal(evaluation.requiresHumanApproval, true);
  assert.deepEqual(evaluation.actionsTaken, []);

  assert.equal(evaluation.summary.totalAgents, 2);
  assert.equal(evaluation.summary.evaluatedAgents, 2);
  assert.equal(evaluation.summary.topPerformers, 1);
  assert.equal(evaluation.summary.agentsNeedingReview, 1);

  assert.equal(evaluation.rankings.length, 2);

  const topPerformer = evaluation.rankings.find(
    agent => agent.agentId === "creative_director"
  );

  assert.ok(topPerformer);
  assert.equal(topPerformer.rank, 1);
  assert.equal(topPerformer.score, 100);
  assert.equal(topPerformer.status, "top_performer");

  const agentNeedingReview = evaluation.rankings.find(
    agent => agent.agentId === "scriptwriter"
  );

  assert.ok(agentNeedingReview);
  assert.equal(agentNeedingReview.rank, 2);
  assert.equal(agentNeedingReview.failureRate, 40);
  assert.equal(agentNeedingReview.status, "needs_review");
  assert.ok(agentNeedingReview.reviewReasons.length > 0);

  const evaluationFinding = report.findings.find(
    item => item.source === "agent_performance_evaluation"
  );

  assert.ok(evaluationFinding);
  assert.equal(evaluationFinding.severity, "warning");
  assert.equal(evaluationFinding.requiresHumanReview, true);
  assert.match(
    evaluationFinding.description,
    /1 agent\(s\)/
  );

  assert.deepEqual(report.actionsTaken, []);
});

test("observer reports bounded evaluation coverage without treating it as a system failure", async () => {
  const performanceRows = Array.from({ length: 101 }, (_, index) => ({
    agent_id: "agent-" + String(index).padStart(3, "0"),
    total_tasks: 5,
    completed_tasks: 5,
    failed_tasks: 0,
    queued_tasks: 0,
    processing_tasks: 0,
    retried_tasks: 0,
    stale_tasks: 0,
    average_duration_seconds: 60,
    latest_created_at: "2026-12-20 10:00:00",
    latest_completed_at: "2026-12-20 10:01:00"
  }));

  const { env } = createHealthyEnvironment([], performanceRows);
  const report = await runObserverChecks({ env });
  const evaluation = report.operations.agentEvaluation;

  assert.equal(report.systemStatus, "healthy");
  assert.equal(evaluation.summary.totalAgents, 101);
  assert.equal(evaluation.summary.returnedAgentCount, 100);
  assert.equal(evaluation.summary.notEvaluatedAgents, 1);
  assert.equal(evaluation.summary.evaluatedAgents, 100);

  const coverageFinding = report.findings.find(
    item => item.source === "agent_performance_coverage"
  );
  assert.ok(coverageFinding);
  assert.equal(coverageFinding.severity, "info");
  assert.equal(coverageFinding.requiresHumanReview, false);
  assert.match(coverageFinding.description, /1 of 101 agent\(s\)/);
  assert.match(coverageFinding.description, /Aggregate task totals remain complete/);
  assert.deepEqual(report.actionsTaken, []);
});

test("observer does not create performance review warnings when all evaluated agents are healthy", async () => {
  const performanceRows = [
    {
      agent_id: "creative_director",
      total_tasks: 5,
      completed_tasks: 5,
      failed_tasks: 0,
      queued_tasks: 0,
      processing_tasks: 0,
      retried_tasks: 0,
      stale_tasks: 0,
      average_duration_seconds: 90,
      latest_created_at: "2026-12-06 10:00:00",
      latest_completed_at: "2026-12-06 10:01:30"
    }
  ];

  const { env } = createHealthyEnvironment(
    [],
    performanceRows
  );

  const report = await runObserverChecks({ env });

  const evaluation = report.operations.agentEvaluation;

  assert.ok(evaluation);
  assert.equal(evaluation.summary.topPerformers, 1);
  assert.equal(evaluation.summary.agentsNeedingReview, 0);

  assert.equal(
    report.findings.some(
      item => item.source === "agent_performance_evaluation"
    ),
    false
  );

  assert.equal(report.systemStatus, "healthy");
  assert.deepEqual(report.actionsTaken, []);
});

test("observer reports failed agent tasks and retry activity separately", async () => {
  const { env } = createHealthyEnvironment([
    {
      agent_id: "scriptwriter",
      status: "failed",
      task_count: 2,
      retried_tasks: 1,
      latest_created_at: "2026-12-02 10:00:00",
      latest_started_at: "2026-12-02 10:01:00",
      latest_completed_at: "2026-12-02 10:02:00"
    },
    {
      agent_id: "scriptwriter",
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
  assert.ok(report.operations.agentEvaluation);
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
  assert.equal(report.findings.length, 2);
  assert.equal(
    report.findings.some(item => item.source === "agent_tasks"),
    true
  );
  assert.equal(
    report.findings.some(item => item.source === "agent_performance"),
    true
  );

  assert.equal(
    JSON.stringify(report.findings).includes("Sensitive database details"),
    false
  );

  assert.equal(report.operations.agentPerformance, null);
  assert.equal(report.operations.agentEvaluation, null);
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
  assert.equal(report.operations.agentEvaluation, null);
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
  assert.ok(report.operations.agentEvaluation);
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
  assert.equal(report.operations.agentEvaluation, null);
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
console.log("Agent performance summary and ranking integration passed.");
console.log("Agents requiring review are reported without automatic changes.");
console.log("Retry activity is reported separately from failed tasks.");
console.log("Database, task queue and agent registry inspection is read-only.");
console.log("No task execution, registry mutation, AI invocation or paid service activation.");
