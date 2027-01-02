import test from "node:test";
import assert from "node:assert/strict";
import {
  createAgentOrchestrationPlan,
  ORCHESTRATOR_PLAN_VERSION
} from "../src/agents/agent-orchestrator-core.js";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const BASE = {
  goal: "Prepare a bounded engineering change",
  budgetUnits: 20,
  deadlineAt: "2026-12-31T12:00:00.000Z",
  now: NOW
};

test("creates a deterministic dependency-ordered plan using enabled registry capabilities", () => {
  const input = {
    ...BASE,
    tasks: [
      { id: "qa", capability: "content_review", dependencies: ["diagnose"], estimatedCostUnits: 2,
        executionContract: { requiredTool: "review_record", requiredPermission: "record_review", autonomyClass: "review_only" } },
      { id: "diagnose", capability: "error_detection", estimatedCostUnits: 3,\n        executionContract: { requiredTool: "logs_read", requiredPermission: "read_logs", autonomyClass: "read_only" } }
    ]
  };
  const first = createAgentOrchestrationPlan(input);
  const second = createAgentOrchestrationPlan(input);
  assert.equal(first.schemaVersion, ORCHESTRATOR_PLAN_VERSION);
  assert.deepEqual(first, second);
  assert.deepEqual(first.tasks.map(task => task.taskId), ["diagnose", "qa"]);
  assert.equal(first.tasks[0].assignedAgentId, "system_observer");
  assert.equal(first.tasks[1].assignedAgentId, "quality_reviewer");\n  assert.deepEqual(first.tasks[1].executionContract, { requiredTool: "review_record", requiredPermission: "record_review", autonomyClass: "review_only" });
  assert.equal(first.policy.automaticExecution, false);
});

test("rejects duplicate task identifiers and unknown dependencies", () => {
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "same", capability: "error_detection" },
      { id: "same", capability: "content_review" }
    ]
  }), /unique/);
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [{ id: "one", capability: "error_detection", dependencies: ["missing"] }]
  }), /does not exist/);
});

test("rejects overlapping file ownership across planned tasks", () => {
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "diagnose", capability: "error_detection", filePaths: ["src/agents"] },
      { id: "fix", capability: "error_detection", filePaths: ["src/agents/agent.js"] }
    ]
  }), /Conflicting task file ownership/);
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "first", capability: "error_detection", filePaths: ["src/agents/a.js"] },
      { id: "second", capability: "error_detection", filePaths: ["src/agents/a.js"] }
    ]
  }), /Conflicting task file ownership/);
});

test("accepts distinct repository-relative file ownership and exposes it in the plan", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "first", capability: "error_detection", filePaths: ["src/agents/a.js"] },
      { id: "second", capability: "error_detection", filePaths: ["tests/a.test.mjs"] }
    ]
  });
  assert.deepEqual(plan.tasks.find(task => task.taskId === "first").filePaths, ["src/agents/a.js"]);
  assert.deepEqual(plan.tasks.find(task => task.taskId === "second").filePaths, ["tests/a.test.mjs"]);
  assert.equal(plan.summary.fileOwnershipCount, 2);
});

test("rejects unsafe and malformed repository-relative file paths", () => {
  for (const filePath of ["/absolute.js", "../escape.js", "src/../escape.js", "src//agent.js", "src\\agent.js", " src/agent.js"]) {
    assert.throws(() => createAgentOrchestrationPlan({
      ...BASE,
      tasks: [{ id: "unsafe", capability: "error_detection", filePaths: [filePath] }]
    }), /canonical repository-relative path|empty, dot, or parent segments/);
  }
});

test("rejects dependency cycles", () => {
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "a", capability: "error_detection", dependencies: ["b"] },
      { id: "b", capability: "content_review", dependencies: ["a"] }
    ]
  }), /cycle detected/);
});

test("rejects plans exceeding budget and deadlines outside the bounded window", () => {
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    budgetUnits: 2,
    tasks: [{ id: "expensive", capability: "error_detection", estimatedCostUnits: 3 }]
  }), /exceeds the orchestration budget/);
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    deadlineAt: "2027-02-01T00:00:00.000Z",
    tasks: [{ id: "one", capability: "error_detection" }]
  }), /within the next 7 days/);
});

test("reports deterministic budget allocation, utilization, and remaining capacity without reserving funds", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    budgetUnits: 20,
    tasks: [
      { id: "diagnose", capability: "error_detection", estimatedCostUnits: 3 },
      { id: "review", capability: "content_review", estimatedCostUnits: 2 }
    ]
  });
  assert.equal(plan.budget.limitUnits, 20);
  assert.equal(plan.budget.estimatedAllocationUnits, 5);
  assert.equal(plan.budget.remainingUnits, 15);
  assert.equal(plan.budget.utilizationBasisPoints, 2500);
  assert.deepEqual(plan.budget.taskAllocations, [
    { taskId: "diagnose", estimatedCostUnits: 3, allocationShareBasisPoints: 6000 },
    { taskId: "review", estimatedCostUnits: 2, allocationShareBasisPoints: 4000 }
  ]);
  assert.equal(plan.budget.reservationApplied, false);
  assert.equal(plan.policy.budgetAccountingOnly, true);
});

test("handles zero-budget plans without division errors", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    budgetUnits: 0,
    tasks: [{ id: "free", capability: "error_detection", estimatedCostUnits: 0 }]
  });
  assert.equal(plan.budget.utilizationBasisPoints, 0);
  assert.equal(plan.budget.remainingUnits, 0);
  assert.equal(plan.budget.taskAllocations[0].allocationShareBasisPoints, 0);
});

test("blocks unsupported capabilities and owner-gates restricted actions", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "unknown", capability: "unregistered_capability" },
      { id: "publish", capability: "campaign_planning", action: "external_publish" }
    ]
  });
  assert.equal(plan.tasks.find(task => task.taskId === "unknown").status, "blocked");
  const publish = plan.tasks.find(task => task.taskId === "publish");
  assert.equal(publish.status, "owner_approval_required");
  assert.equal(publish.assignedAgentId, null);
  assert.equal(publish.requiresOwnerApproval, true);
});

test("does not preselect any agent when an execution contract is missing", () => {\n  const plan = createAgentOrchestrationPlan({\n    ...BASE, tasks: [{ id: "uncontracted", capability: "error_detection" }]\n  });\n  assert.equal(plan.tasks[0].assignedAgentId, null);\n  assert.equal(plan.tasks[0].status, "blocked");\n  assert.equal(plan.tasks[0].reason, "explicit_execution_contract_required");\n  assert.equal(plan.summary.assignedCount, 0);\n});\n\ntest("does not preselect an agent that fails an explicit execution contract", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    tasks: [{ id: "restricted-tool", capability: "error_detection",
      executionContract: { requiredTool: "write_code", requiredPermission: "write_code", autonomyClass: "read_only" } }]
  });
  assert.equal(plan.tasks[0].status, "blocked");
  assert.equal(plan.tasks[0].assignedAgentId, null);
});

test("rejects malformed execution contracts and unsupported autonomy classes", () => {
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE, tasks: [{ id: "one", capability: "error_detection",
      executionContract: { requiredTool: "logs_read", requiredPermission: "read_logs", autonomyClass: "unbounded" } }]
  }), /autonomyClass is unsupported/);
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE, tasks: [{ id: "one", capability: "error_detection", executionContract: {} }]
  }), /requiredTool is required/);
});

test("rejects malformed task shapes, duplicate dependencies, and invalid retry limits", () => {
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [{ id: "one", capability: "error_detection", dependencies: ["x", "x"] }]
  }), /unique/);
  assert.throws(() => createAgentOrchestrationPlan({
    ...BASE,
    tasks: [{ id: "one", capability: "error_detection", maxAttempts: 0 }]
  }), /maxAttempts/);
});


test("blocks dependent tasks when a prerequisite is blocked", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      { id: "missing-capability", capability: "unregistered_capability" },
      {
        id: "dependent",
        capability: "error_detection",
        dependencies: ["missing-capability"],
        executionContract: {
          requiredTool: "logs_read",
          requiredPermission: "read_logs",
          autonomyClass: "read_only"
        }
      },
      {
        id: "downstream",
        capability: "error_detection",
        dependencies: ["dependent"],
        executionContract: {
          requiredTool: "logs_read",
          requiredPermission: "read_logs",
          autonomyClass: "read_only"
        }
      }
    ]
  });
  const dependent = plan.tasks.find(task => task.taskId === "dependent");
  const downstream = plan.tasks.find(task => task.taskId === "downstream");
  assert.equal(dependent.status, "blocked");
  assert.equal(dependent.assignedAgentId, null);
  assert.equal(dependent.reason, "dependency_not_ready");
  assert.equal(downstream.status, "blocked");
  assert.equal(downstream.assignedAgentId, null);
  assert.equal(downstream.reason, "dependency_not_ready");
});

test("blocks dependent tasks when a prerequisite requires owner approval", () => {
  const plan = createAgentOrchestrationPlan({
    ...BASE,
    tasks: [
      {
        id: "publish",
        capability: "campaign_planning",
        action: "external_publish"
      },
      {
        id: "prepare-followup",
        capability: "script_writing",
        dependencies: ["publish"],
        executionContract: {
          requiredTool: "content_draft",
          requiredPermission: "create_draft",
          autonomyClass: "draft_only"
        }
      }
    ]
  });
  const publish = plan.tasks.find(task => task.taskId === "publish");
  const followup = plan.tasks.find(task => task.taskId === "prepare-followup");
  assert.equal(publish.status, "owner_approval_required");
  assert.equal(followup.status, "blocked");
  assert.equal(followup.assignedAgentId, null);
  assert.equal(followup.reason, "dependency_not_ready");
});
