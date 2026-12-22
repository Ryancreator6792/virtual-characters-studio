
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getAgentPerformanceSummary
} from "../src/agents/agent-performance-store.js";

function createDatabase(rows = [], options = {}) {
  let capturedSql = "";

  const db = {
    prepare(sql) {
      capturedSql = sql;

      return {
        async all() {
          if (options.throwOnQuery) {
            throw new Error("Private database error");
          }

          return options.result ?? { results: rows };
        }
      };
    }
  };

  return {
    db,
    getSql: () => capturedSql
  };
}

test("Agent performance summary calculates task metrics correctly", async () => {
  const { db } = createDatabase([
    {
      agent_id: "Scriptwriter",
      total_tasks: 10,
      completed_tasks: 7,
      failed_tasks: 1,
      queued_tasks: 1,
      processing_tasks: 1,
      retried_tasks: 2,
      stale_tasks: 1,
      average_duration_seconds: 42.6,
      latest_created_at: "2026-12-06 10:00:00",
      latest_completed_at: "2026-12-06 11:00:00"
    },
    {
      agent_id: "Visual Director",
      total_tasks: 4,
      completed_tasks: 2,
      failed_tasks: 2,
      queued_tasks: 0,
      processing_tasks: 0,
      retried_tasks: 1,
      stale_tasks: 0,
      average_duration_seconds: 15,
      latest_created_at: "2026-12-06 09:00:00",
      latest_completed_at: "2026-12-06 09:30:00"
    }
  ]);

  const report = await getAgentPerformanceSummary({ db });

  assert.equal(report.agentCount, 2);

  assert.equal(report.totals.totalTasks, 14);
  assert.equal(report.totals.completedTasks, 9);
  assert.equal(report.totals.failedTasks, 3);
  assert.equal(report.totals.queuedTasks, 1);
  assert.equal(report.totals.processingTasks, 1);
  assert.equal(report.totals.retriedTasks, 3);
  assert.equal(report.totals.staleTasks, 1);
  assert.equal(report.totals.resolvedTasks, 12);

  assert.equal(report.totals.successRate, 75);
  assert.equal(report.totals.failureRate, 25);

  assert.equal(report.agents[0].agentId, "Scriptwriter");
  assert.equal(report.agents[0].successRate, 87.5);
  assert.equal(report.agents[0].failureRate, 12.5);
  assert.equal(report.agents[0].averageDurationSeconds, 43);

  assert.equal(report.agents[1].agentId, "Visual Director");
  assert.equal(report.agents[1].successRate, 50);
  assert.equal(report.agents[1].failureRate, 50);

  assert.equal(report.thresholds.queuedHours, 24);
  assert.equal(report.thresholds.processingMinutes, 30);

  assert.ok(
    Number.isFinite(Date.parse(report.generatedAt)),
    "generatedAt must be a valid timestamp"
  );
});

test("Agent performance query uses safe aggregate fields only", async () => {
  const { db, getSql } = createDatabase([]);

  await getAgentPerformanceSummary({ db });

  const sql = getSql();

  assert.match(sql, /FROM agent_tasks/i);
  assert.match(sql, /GROUP BY agent_role/i);
  assert.match(sql, /ORDER BY total_tasks DESC/i);
  assert.match(sql, /LIMIT 100/i);

  assert.match(sql, /attempts > 1/i);
  assert.match(sql, /-24 hours/i);
  assert.match(sql, /-30 minutes/i);

  assert.match(sql, /average_duration_seconds/i);
  assert.match(sql, /julianday/i);

  assert.doesNotMatch(sql, /input_data/i);
  assert.doesNotMatch(sql, /output_data/i);
  assert.doesNotMatch(sql, /error_message/i);
});

test("Agent performance summary handles empty task history", async () => {
  const { db } = createDatabase([]);

  const report = await getAgentPerformanceSummary({ db });

  assert.equal(report.agentCount, 0);
  assert.equal(report.agents.length, 0);

  assert.equal(report.totals.totalTasks, 0);
  assert.equal(report.totals.completedTasks, 0);
  assert.equal(report.totals.failedTasks, 0);
  assert.equal(report.totals.resolvedTasks, 0);

  assert.equal(report.totals.successRate, null);
  assert.equal(report.totals.failureRate, null);
});

test("Agent performance rates are null when no tasks are resolved", async () => {
  const { db } = createDatabase([
    {
      agent_id: "Marketing Manager",
      total_tasks: 3,
      completed_tasks: 0,
      failed_tasks: 0,
      queued_tasks: 2,
      processing_tasks: 1,
      retried_tasks: 0,
      stale_tasks: 0,
      average_duration_seconds: null,
      latest_created_at: null,
      latest_completed_at: null
    }
  ]);

  const report = await getAgentPerformanceSummary({ db });
  const agent = report.agents[0];

  assert.equal(agent.successRate, null);
  assert.equal(agent.failureRate, null);
  assert.equal(agent.resolvedTasks, 0);
  assert.equal(agent.averageDurationSeconds, null);
});

test("Agent performance summary filters empty agent identifiers", async () => {
  const { db } = createDatabase([
    {
      agent_id: "  ",
      total_tasks: 5,
      completed_tasks: 5
    },
    {
      agent_id: "Quality Reviewer",
      total_tasks: 2,
      completed_tasks: 2
    }
  ]);

  const report = await getAgentPerformanceSummary({ db });

  assert.equal(report.agentCount, 1);
  assert.equal(report.agents[0].agentId, "Quality Reviewer");
});

test("Agent performance summary normalizes unsafe numeric values", async () => {
  const { db } = createDatabase([
    {
      agent_id: "System Observer",
      total_tasks: -5,
      completed_tasks: 2,
      failed_tasks: -1,
      queued_tasks: "invalid",
      processing_tasks: 1,
      retried_tasks: 0,
      stale_tasks: 0,
      average_duration_seconds: -20,
      latest_created_at: 12345,
      latest_completed_at: null
    }
  ]);

  const report = await getAgentPerformanceSummary({ db });
  const agent = report.agents[0];

  assert.equal(agent.totalTasks, 0);
  assert.equal(agent.completedTasks, 2);
  assert.equal(agent.failedTasks, 0);
  assert.equal(agent.queuedTasks, 0);
  assert.equal(agent.processingTasks, 1);

  assert.equal(agent.averageDurationSeconds, null);
  assert.equal(agent.latestCreatedAt, null);
  assert.equal(agent.latestCompletedAt, null);
});

test("Agent performance summary rejects a missing database", async () => {
  await assert.rejects(
    () => getAgentPerformanceSummary(),
    /database is unavailable/i
  );

  await assert.rejects(
    () => getAgentPerformanceSummary({ db: {} }),
    /database is unavailable/i
  );
});

test("Agent performance summary hides database query errors", async () => {
  const { db } = createDatabase([], {
    throwOnQuery: true
  });

  await assert.rejects(
    () => getAgentPerformanceSummary({ db }),
    error => {
      assert.match(error.message, /query failed/i);
      assert.doesNotMatch(error.message, /Private database error/);
      return true;
    }
  );
});

test("Agent performance summary rejects invalid query results", async () => {
  const { db } = createDatabase([], {
    result: { success: true }
  });

  await assert.rejects(
    () => getAgentPerformanceSummary({ db }),
    /invalid agent performance query result/i
  );
});

test("Agent performance summary does not expose task private data", async () => {
  const { db } = createDatabase([
    {
      agent_id: "Scriptwriter",
      total_tasks: 1,
      completed_tasks: 1,
      failed_tasks: 0,
      queued_tasks: 0,
      processing_tasks: 0,
      retried_tasks: 0,
      stale_tasks: 0,
      average_duration_seconds: 10,
      latest_created_at: "2026-12-06 10:00:00",
      latest_completed_at: "2026-12-06 10:00:10",
      input_data: "PRIVATE_INPUT",
      output_data: "PRIVATE_OUTPUT",
      error_message: "PRIVATE_ERROR"
    }
  ]);

  const report = await getAgentPerformanceSummary({ db });
  const serialized = JSON.stringify(report);

  assert.doesNotMatch(serialized, /PRIVATE_INPUT/);
  assert.doesNotMatch(serialized, /PRIVATE_OUTPUT/);
  assert.doesNotMatch(serialized, /PRIVATE_ERROR/);
});
