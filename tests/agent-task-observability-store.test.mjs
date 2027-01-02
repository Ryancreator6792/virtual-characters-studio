import test from "node:test";
import assert from "node:assert/strict";

import {
  getAgentTaskObservabilitySummary
} from "../src/agents/agent-task-observability-store.js";

function database(rows = [], options = {}) {
  const queries = [];
  return {
    queries,
    db: {
      prepare(sql) {
        queries.push(sql);
        return {
          async all() {
            if (options.fail) throw new Error("PRIVATE_DATABASE_FAILURE");
            return options.invalidResult ? {} : { results: rows };
          }
        };
      }
    }
  };
}

test("consolidates task status and agent performance metrics in one safe aggregate query", async () => {
  const { db, queries } = database([
    {
      status: "completed", agent_id: "scriptwriter", task_count: 3,
      retried_tasks: 1, stale_tasks: 0,
      latest_created_at: "2026-12-20 10:00:00",
      latest_started_at: "2026-12-20 10:01:00",
      latest_completed_at: "2026-12-20 10:02:00",
      completed_tasks: 3, failed_tasks: 0, queued_tasks: 0, processing_tasks: 0,
      duration_total_seconds: 90, duration_sample_count: 3
    },
    {
      status: "failed", agent_id: "scriptwriter", task_count: 1,
      retried_tasks: 0, stale_tasks: 0,
      latest_created_at: "2026-12-20 11:00:00",
      latest_started_at: "2026-12-20 11:01:00",
      latest_completed_at: "2026-12-20 11:02:00",
      completed_tasks: 0, failed_tasks: 1, queued_tasks: 0, processing_tasks: 0,
      duration_total_seconds: 30, duration_sample_count: 1
    },
    {
      status: "queued", agent_id: "scriptwriter", task_count: 2,
      retried_tasks: 1, stale_tasks: 1,
      latest_created_at: "2026-12-20 12:00:00",
      latest_started_at: null, latest_completed_at: null,
      completed_tasks: 0, failed_tasks: 0, queued_tasks: 2, processing_tasks: 0,
      duration_total_seconds: 0, duration_sample_count: 0
    },
    {
      status: "queued", agent_id: null, task_count: 1,
      retried_tasks: 0, stale_tasks: 0,
      latest_created_at: "2026-12-20 13:00:00",
      latest_started_at: null, latest_completed_at: null,
      completed_tasks: 0, failed_tasks: 0, queued_tasks: 1, processing_tasks: 0,
      duration_total_seconds: 0, duration_sample_count: 0,
      input_data: "PRIVATE_INPUT", output_data: "PRIVATE_OUTPUT",
      error_message: "PRIVATE_ERROR"
    }
  ]);

  const result = await getAgentTaskObservabilitySummary({ db });

  assert.equal(queries.length, 1);
  assert.match(queries[0], /GROUP BY status, agent_role/i);
  assert.match(queries[0], /duration_total_seconds/i);
  assert.doesNotMatch(queries[0], /input_data|output_data|error_message/i);

  const task = result.taskSummary;
  assert.equal(task.totalTasks, 7);
  assert.equal(task.retriedTasks, 2);
  assert.equal(task.staleTasks, 1);
  assert.equal(task.statuses.find(row => row.status === "queued").taskCount, 3);
  assert.equal(task.thresholds.queuedHours, 24);
  assert.equal(task.thresholds.processingMinutes, 30);

  const performance = result.performanceSummary;
  assert.equal(performance.agentCount, 1);
  assert.equal(performance.totals.totalTasks, 6);
  assert.equal(performance.totals.completedTasks, 3);
  assert.equal(performance.totals.failedTasks, 1);
  assert.equal(performance.totals.queuedTasks, 2);
  assert.equal(performance.totals.retriedTasks, 2);
  assert.equal(performance.totals.staleTasks, 1);
  assert.equal(performance.totals.successRate, 75);
  assert.equal(performance.totals.failureRate, 25);
  assert.equal(performance.agents[0].averageDurationSeconds, 30);

  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_INPUT|PRIVATE_OUTPUT|PRIVATE_ERROR/);
});

test("returns empty task and performance summaries for an empty task table", async () => {
  const { db } = database();
  const result = await getAgentTaskObservabilitySummary({ db });

  assert.equal(result.taskSummary.totalTasks, 0);
  assert.deepEqual(result.taskSummary.statuses, []);
  assert.equal(result.performanceSummary.agentCount, 0);
  assert.equal(result.performanceSummary.totals.successRate, null);
});

test("keeps aggregate totals complete when returned agent details are capped", async () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    status: "completed",
    agent_id: `agent-${String(index).padStart(3, "0")}`,
    task_count: 1,
    retried_tasks: 0,
    stale_tasks: 0,
    latest_created_at: "2026-12-20 10:00:00",
    latest_started_at: "2026-12-20 10:01:00",
    latest_completed_at: "2026-12-20 10:02:00",
    completed_tasks: 1,
    failed_tasks: 0,
    queued_tasks: 0,
    processing_tasks: 0,
    duration_total_seconds: 30,
    duration_sample_count: 1
  }));
  const { db } = database(rows);

  const result = await getAgentTaskObservabilitySummary({ db });
  const performance = result.performanceSummary;

  assert.equal(performance.agentCount, 101);
  assert.equal(performance.returnedAgentCount, 100);
  assert.equal(performance.agents.length, 100);
  assert.equal(performance.agents.some(agent => agent.agentId === "agent-100"), false);
  assert.equal(performance.totals.totalTasks, 101);
  assert.equal(performance.totals.completedTasks, 101);
  assert.equal(performance.totals.resolvedTasks, 101);
  assert.equal(performance.totals.successRate, 100);
  assert.equal(performance.totals.failureRate, 0);
});

test("fails closed and hides raw database errors", async () => {
  const { db } = database([], { fail: true });
  await assert.rejects(
    () => getAgentTaskObservabilitySummary({ db }),
    error => {
      assert.equal(error.message, "Agent task observability query failed.");
      assert.doesNotMatch(error.message, /PRIVATE_DATABASE_FAILURE/);
      return true;
    }
  );
});

test("rejects missing databases and malformed query results", async () => {
  await assert.rejects(
    () => getAgentTaskObservabilitySummary(),
    /Agent task database is unavailable/
  );

  const { db } = database([], { invalidResult: true });
  await assert.rejects(
    () => getAgentTaskObservabilitySummary({ db }),
    /Invalid agent task observability query result/
  );
});

test("classifies stale processing tasks from lease expiry and heartbeat health", async () => {
  const { db, queries } = database([
    {
      status: "processing", agent_id: "scriptwriter", task_count: 4,
      retried_tasks: 0, stale_tasks: 3,
      expired_lease_tasks: 1,
      missing_lease_metadata_tasks: 1,
      stale_heartbeat_tasks: 1,
      latest_created_at: "2027-01-02 09:00:00",
      latest_started_at: "2027-01-02 09:01:00",
      latest_completed_at: null,
      completed_tasks: 0, failed_tasks: 0, queued_tasks: 0, processing_tasks: 4,
      active_lease_count: 1,
      duration_total_seconds: 0, duration_sample_count: 0
    }
  ]);

  const result = await getAgentTaskObservabilitySummary({ db });
  const status = result.taskSummary.statuses.find(item => item.status === "processing");
  const agent = result.performanceSummary.agents.find(item => item.agentId === "scriptwriter");

  assert.match(queries[0], /lease_expires_at IS NULL/i);
  assert.match(queries[0], /datetime\(lease_expires_at\) <= datetime\('now'\)/i);
  assert.match(queries[0], /heartbeat_at IS NULL/i);
  assert.match(queries[0], /stale_heartbeat_tasks/i);
  assert.equal(result.taskSummary.staleTasks, 3);
  assert.equal(result.taskSummary.expiredLeaseTasks, 1);
  assert.equal(result.taskSummary.missingLeaseMetadataTasks, 1);
  assert.equal(result.taskSummary.staleHeartbeatTasks, 1);
  assert.equal(status.expiredLeaseTasks, 1);
  assert.equal(status.missingLeaseMetadataTasks, 1);
  assert.equal(status.staleHeartbeatTasks, 1);
  assert.equal(agent.expiredLeaseTasks, 1);
  assert.equal(agent.missingLeaseMetadataTasks, 1);
  assert.equal(agent.staleHeartbeatTasks, 1);
});

console.log("Consolidated Agent Task Observability tests passed.");


test("counts tasks without a usable agent role separately from agent performance totals", async () => {
  const { db } = database([
    {
      status: "queued", agent_id: "", task_count: 2,
      retried_tasks: 0, stale_tasks: 0,
      latest_created_at: "2026-12-20 13:00:00",
      latest_started_at: null, latest_completed_at: null,
      completed_tasks: 0, failed_tasks: 0, queued_tasks: 2, processing_tasks: 0,
      duration_total_seconds: 0, duration_sample_count: 0
    },
    {
      status: "completed", agent_id: "scriptwriter", task_count: 1,
      retried_tasks: 0, stale_tasks: 0,
      latest_created_at: "2026-12-20 14:00:00",
      latest_started_at: "2026-12-20 14:01:00",
      latest_completed_at: "2026-12-20 14:02:00",
      completed_tasks: 1, failed_tasks: 0, queued_tasks: 0, processing_tasks: 0,
      duration_total_seconds: 60, duration_sample_count: 1
    }
  ]);

  const result = await getAgentTaskObservabilitySummary({ db });
  assert.equal(result.taskSummary.totalTasks, 3);
  assert.equal(result.taskSummary.unattributedTasks, 2);
  assert.equal(result.performanceSummary.agentCount, 1);
  assert.equal(result.performanceSummary.totals.totalTasks, 1);
});


test("reports registered lease capacity from unexpired processing leases", async () => {
  const { db, queries } = database([
    {
      status: "processing",
      agent_id: "scriptwriter",
      task_count: 2,
      retried_tasks: 0,
      stale_tasks: 0,
      active_lease_count: 2,
      latest_created_at: "2027-01-02 10:00:00",
      latest_started_at: "2027-01-02 10:01:00",
      latest_completed_at: null,
      completed_tasks: 0,
      failed_tasks: 0,
      queued_tasks: 0,
      processing_tasks: 2,
      duration_total_seconds: 0,
      duration_sample_count: 0
    }
  ]);

  const result = await getAgentTaskObservabilitySummary({ db });
  const capacity = result.capacitySummary;
  const scriptwriter = capacity.agents.find(agent => agent.agentId === "scriptwriter");

  assert.match(queries[0], /lease_expires_at/i);
  assert.match(queries[0], /datetime\(lease_expires_at\) > datetime\('now'\)/i);
  assert.ok(capacity.agentCount > 0);
  assert.ok(scriptwriter);
  assert.equal(scriptwriter.maxConcurrentTasks, 1);
  assert.equal(scriptwriter.activeLeases, 2);
  assert.equal(scriptwriter.availableSlots, 0);
  assert.equal(scriptwriter.atCapacity, true);
  assert.equal(scriptwriter.capacityExceeded, true);
  assert.equal(capacity.capacityExceededAgentCount, 1);
  assert.equal(capacity.activeLeaseCount, 2);
});


test("includes active leases for unregistered agents in the global capacity totals", async () => {
  const { db } = database([
    {
      status: "processing",
      agent_id: "scriptwriter",
      task_count: 1,
      retried_tasks: 0,
      stale_tasks: 0,
      active_lease_count: 1,
      latest_created_at: "2027-01-02 10:00:00",
      latest_started_at: "2027-01-02 10:01:00",
      latest_completed_at: null,
      completed_tasks: 0,
      failed_tasks: 0,
      queued_tasks: 0,
      processing_tasks: 1,
      duration_total_seconds: 0,
      duration_sample_count: 0
    },
    {
      status: "processing",
      agent_id: "retired_or_unknown_agent",
      task_count: 2,
      retried_tasks: 0,
      stale_tasks: 0,
      active_lease_count: 2,
      latest_created_at: "2027-01-02 10:02:00",
      latest_started_at: "2027-01-02 10:03:00",
      latest_completed_at: null,
      completed_tasks: 0,
      failed_tasks: 0,
      queued_tasks: 0,
      processing_tasks: 2,
      duration_total_seconds: 0,
      duration_sample_count: 0
    }
  ]);

  const result = await getAgentTaskObservabilitySummary({ db });
  const capacity = result.capacitySummary;

  assert.equal(capacity.registeredActiveLeaseCount, 1);
  assert.equal(capacity.unmanagedActiveLeaseCount, 2);
  assert.equal(capacity.activeLeaseCount, 3);
  assert.equal(capacity.unmanagedAgentCount, 1);
  assert.deepEqual(capacity.unmanagedAgents, [{
    agentId: "retired_or_unknown_agent",
    activeLeases: 2,
    registryStatus: "unregistered"
  }]);
});
