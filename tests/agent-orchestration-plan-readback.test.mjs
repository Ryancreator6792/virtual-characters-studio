import test from "node:test";
import assert from "node:assert/strict";
import { getAgentOrchestrationPlan } from "../src/agents/agent-orchestration-plan-readback.js";

const storedPlan = {
  schemaVersion: "1.0.0",
  goal: "Prepare a safe engineering change",
  deadlineAt: "2026-12-31T12:00:00.000Z",
  budgetUnits: 10,
  totalEstimatedCostUnits: 3,
  policy: { automaticExecution: false, automaticAssignment: false },
  tasks: [
    { taskId: "diagnose", capability: "error_detection", dependencies: [],
      assignedAgentId: "system_observer", status: "planned",
      reason: "eligible_agent_selected", estimatedCostUnits: 2,
      maxAttempts: 2, requiresOwnerApproval: false,
      executionContract: { requiredTool: "logs_read", requiredPermission: "read_logs", autonomyClass: "read_only" } },
    { taskId: "review", capability: "content_review", dependencies: ["diagnose"],
      assignedAgentId: "quality_reviewer", status: "planned",
      reason: "eligible_agent_selected", estimatedCostUnits: 1,
      maxAttempts: 1, requiresOwnerApproval: false }
  ]
};
function createDb({ plan = storedPlan, mutateTask = null, mutatePlanRow = null, missing = false } = {}) {
  const row = {
    id: "plan-001", idempotency_key: "goal:engineering-001",
    schema_version: plan.schemaVersion, goal: plan.goal, status: "planned",
    budget_units: plan.budgetUnits, total_estimated_cost_units: plan.totalEstimatedCostUnits,
    deadline_at: plan.deadlineAt, created_by: "system_orchestrator",
    plan_json: JSON.stringify(plan), created_at: "2026-12-30 00:00:00"
  };
  if (mutatePlanRow) mutatePlanRow(row);
  const rows = plan.tasks.map((task, ordinal) => ({
    task_key: task.taskId, ordinal, capability: task.capability,
    dependencies_json: JSON.stringify(task.dependencies),
    assigned_agent_id: task.assignedAgentId, status: task.status, reason: task.reason,
    estimated_cost_units: task.estimatedCostUnits, max_attempts: task.maxAttempts,
    requires_owner_approval: task.requiresOwnerApproval ? 1 : 0
  }));
  if (mutateTask) mutateTask(rows);
  return {
    prepare(sql) {
      let value;
      return {
        bind(input) { value = input; return this; },
        async first() {
          assert.match(sql, /SELECT/);
          assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
          return missing ? null : value === row.id || value === row.idempotency_key ? row : null;
        },
        async all() {
          assert.match(sql, /SELECT/);
          assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
          return { results: rows };
        }
      };
    }
  };
}

test("reads by idempotency key and verifies the complete task graph", async () => {
  const result = await getAgentOrchestrationPlan({
    db: createDb(), idempotencyKey: "goal:engineering-001"
  });
  assert.equal(result.integrity.verified, true);
  assert.equal(result.integrity.taskCount, 2);
  assert.deepEqual(result.plan.tasks[1].dependencies, ["diagnose"]);
  assert.equal(result.integrity.readOnly, true);
  assert.deepEqual(result.plan.tasks[0].executionContract, storedPlan.tasks[0].executionContract);
});

test("reads by plan ID and returns null when no plan exists", async () => {
  const found = await getAgentOrchestrationPlan({ db: createDb(), planId: "plan-001" });
  assert.equal(found.plan.id, "plan-001");
  const missing = await getAgentOrchestrationPlan({
    db: createDb({ missing: true }), planId: "unknown"
  });
  assert.equal(missing, null);
});

test("requires exactly one lookup key", async () => {
  const db = createDb();
  await assert.rejects(getAgentOrchestrationPlan({ db }), /exactly one/);
  await assert.rejects(getAgentOrchestrationPlan({
    db, planId: "plan-001", idempotencyKey: "goal:engineering-001"
  }), /exactly one/);
});

test("rejects a persisted task graph that differs from the plan snapshot", async () => {
  const db = createDb({ mutateTask(rows) { rows[1].assigned_agent_id = "system_observer"; } });
  await assert.rejects(getAgentOrchestrationPlan({
    db, planId: "plan-001"
  }), /does not match its plan snapshot/);
});

test("rejects an incomplete persisted task graph", async () => {
  const db = createDb({ mutateTask(rows) { rows.pop(); } });
  await assert.rejects(getAgentOrchestrationPlan({
    db, idempotencyKey: "goal:engineering-001"
  }), /incomplete/);
});

test("rejects invalid stored plan JSON and metadata mismatch", async () => {\n  const invalidContract = createDb({ plan: { ...storedPlan, tasks: [\n    { ...storedPlan.tasks[0], executionContract: { requiredTool: "", requiredPermission: "read_logs", autonomyClass: "read_only" } },\n    storedPlan.tasks[1]\n  ] } });\n  await assert.rejects(getAgentOrchestrationPlan({ db: invalidContract, planId: "plan-001" }), /execution contract is invalid/);
  const invalid = createDb({ plan: { ...storedPlan, policy: { automaticExecution: true, automaticAssignment: false } } });
  await assert.rejects(getAgentOrchestrationPlan({ db: invalid, planId: "plan-001" }), /contract is invalid/);
  const mismatch = createDb({ mutatePlanRow(row) { row.goal = "Different goal"; } });
  await assert.rejects(getAgentOrchestrationPlan({ db: mismatch, planId: "plan-001" }), /metadata does not match/);
});
