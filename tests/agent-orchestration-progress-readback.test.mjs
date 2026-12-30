import test from "node:test";
import assert from "node:assert/strict";
import { getAgentOrchestrationProgress } from "../src/agents/agent-orchestration-progress-readback.js";

const plan = {
  schemaVersion: "1.0.0",
  goal: "Build the VCS agent workforce",
  deadlineAt: "2027-01-02T12:00:00.000Z",
  budgetUnits: 10,
  totalEstimatedCostUnits: 2,
  policy: { automaticExecution: false, automaticAssignment: false },
  tasks: [{
    taskId: "diagnose", capability: "error_detection", dependencies: [],
    assignedAgentId: "system_observer", status: "planned",
    reason: "eligible_agent_selected", estimatedCostUnits: 2,
    maxAttempts: 2, requiresOwnerApproval: false
  }]
};

function createDb({ events = [], missingPlan = false, sequenceGap = false } = {}) {
  const planRow = {
    id: "plan-001", idempotency_key: "goal:workforce",
    schema_version: plan.schemaVersion, goal: plan.goal, status: "planned",
    budget_units: plan.budgetUnits, total_estimated_cost_units: plan.totalEstimatedCostUnits,
    deadline_at: plan.deadlineAt, created_by: "system_orchestrator",
    plan_json: JSON.stringify(plan), created_at: "2026-12-30 00:00:00"
  };
  const taskRows = plan.tasks.map((task, ordinal) => ({
    task_key: task.taskId, ordinal, capability: task.capability,
    dependencies_json: JSON.stringify(task.dependencies),
    assigned_agent_id: task.assignedAgentId, status: task.status, reason: task.reason,
    estimated_cost_units: task.estimatedCostUnits, max_attempts: task.maxAttempts,
    requires_owner_approval: 0
  }));
  const storedEvents = events.map((event, index) => ({
    event_id: "event-" + (index + 1), plan_id: "plan-001",
    task_key: event.taskId ?? null, event_sequence: sequenceGap ? index + 2 : index + 1,
    event_type: event.type, status: event.status ?? null, actor: "system_orchestrator",
    reason_code: "test_event", idempotency_key: "event-key-" + (index + 1),
    metadata_json: JSON.stringify({}), created_at: "2026-12-30 00:01:00"
  }));
  return {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          assert.match(sql, /SELECT/);
          assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
          if (sql.includes("FROM agent_orchestration_plans")) {
            return missingPlan ? null : planRow;
          }
          return null;
        },
        async all() {
          assert.match(sql, /SELECT/);
          assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
          if (sql.includes("FROM agent_orchestration_tasks")) return { results: taskRows };
          if (sql.includes("FROM agent_orchestration_events")) {
            return { results: storedEvents.filter(row => row.plan_id === values[0]) };
          }
          return { results: [] };
        }
      };
    }
  };
}

test("builds progress from database-verified plan and event readbacks", async () => {
  const db = createDb({ events: [
    { type: "plan_status_changed", status: "running" },
    { type: "task_status_changed", status: "running", taskId: "diagnose" },
    { type: "task_status_changed", status: "completed", taskId: "diagnose" }
  ] });
  const result = await getAgentOrchestrationProgress({ db, planId: "plan-001" });
  assert.equal(result.status, "running");
  assert.equal(result.tasks[0].status, "completed");
  assert.equal(result.completedTaskCount, 1);
  assert.equal(result.sourceEvidence.planSnapshotVerified, true);
  assert.equal(result.sourceEvidence.taskGraphVerified, true);
  assert.equal(result.sourceEvidence.eventStreamVersion, 3);
  assert.deepEqual(result.integrity, { verified: true, readOnly: true, databaseBacked: true });
  assert.equal(result.safety.databaseWrites, false);
  assert.equal(result.safety.taskExecution, false);
});

test("returns null when the requested plan does not exist", async () => {
  assert.equal(await getAgentOrchestrationProgress({
    db: createDb({ missingPlan: true }), planId: "missing"
  }), null);
});

test("fails closed when the persisted event sequence is incomplete", async () => {
  const db = createDb({
    events: [{ type: "plan_status_changed", status: "running" }],
    sequenceGap: true
  });
  await assert.rejects(
    getAgentOrchestrationProgress({ db, planId: "plan-001" }),
    /sequence is incomplete or inconsistent/
  );
});

test("rejects an impossible persisted status history", async () => {
  const db = createDb({ events: [
    { type: "plan_status_changed", status: "completed" },
    { type: "plan_status_changed", status: "running" }
  ] });
  await assert.rejects(
    getAgentOrchestrationProgress({ db, planId: "plan-001" }),
    /illegal status transition/
  );
});
