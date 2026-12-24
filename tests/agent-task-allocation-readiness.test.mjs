
import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateAgentTaskAllocationReadiness
} from "../src/agents/agent-task-allocation-readiness.js";

import {
  planAgentTaskAllocations
} from "../src/agents/agent-task-allocation-policy.js";

function createDecision(overrides = {}) {
  return {
    taskId: 1,
    taskType: "episode_outline_draft",
    decision: "assignment_recommended",
    eligible: true,
    recommendedAgentId: "scriptwriter",
    requiredCapability: "story_outlining",
    requiredTool: "content_draft",
    requiredPermission: "create_draft",
    assignedAgentId: "",
    requiresOwnerApproval: false,
    ...overrides
  };
}

function createPolicyDecisions(tasks) {
  return planAgentTaskAllocations({ tasks }).decisions;
}

test("rejects missing or invalid decision collections", () => {
  assert.throws(
    () => evaluateAgentTaskAllocationReadiness(),
    /array/
  );

  assert.throws(
    () => evaluateAgentTaskAllocationReadiness({
      decisions: {}
    }),
    /array/
  );
});

test("rejects more than 50 decisions", () => {
  const decisions = Array.from(
    { length: 51 },
    (_, index) => createDecision({
      taskId: index + 1
    })
  );

  assert.throws(
    () => evaluateAgentTaskAllocationReadiness({
      decisions
    }),
    /limit exceeded/
  );
});

test("rejects malformed decision records", () => {
  const invalidRecords = [
    null,
    {},
    { taskId: 0, taskType: "episode_outline_draft" },
    { taskId: "invalid", taskType: "episode_outline_draft" }
  ];

  for (const decision of invalidRecords) {
    assert.throws(
      () => evaluateAgentTaskAllocationReadiness({
        decisions: [decision]
      }),
      /Invalid allocation decision/
    );
  }
});

test("preserves and blocks decisions with a missing task type", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        taskType: "",
        recommendedAgentId: "",
        requiredCapability: "",
        requiredTool: "",
        requiredPermission: "",
        eligible: false,
        decision: "unsupported"
      })
    ]
  });

  assert.equal(report.summary.totalTasks, 1);
  assert.equal(report.summary.blockedTasks, 1);
  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(report.decisions[0].readyForAssignment, false);
  assert.equal(report.decisions[0].reason, "missing_task_type");
});

test("marks an eligible Scriptwriter decision ready for manual review", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [createDecision()]
  });

  const result = report.decisions[0];

  assert.equal(
    result.readiness,
    "eligible_for_manual_assignment_review"
  );
  assert.equal(result.readyForAssignment, true);
  assert.equal(
    result.reason,
    "agent_capability_tool_and_permission_revalidated"
  );
  assert.equal(result.requiresOwnerApproval, false);
});

test("accepts an already assigned correct agent", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        decision: "ready",
        assignedAgentId: "scriptwriter"
      })
    ]
  });

  assert.equal(
    report.decisions[0].readyForAssignment,
    true
  );
});

test("blocks unsupported task types", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        taskType: "unknown_operation",
        recommendedAgentId: "",
        requiredCapability: "",
        requiredTool: "",
        requiredPermission: "",
        eligible: false,
        decision: "unsupported"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(
    report.decisions[0].reason,
    "unsupported_task_type"
  );
  assert.equal(
    report.decisions[0].readyForAssignment,
    false
  );
});

test("blocks mismatched recommended agent", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        recommendedAgentId: "marketing_manager"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(
    report.decisions[0].reason,
    "allocation_policy_mismatch"
  );
});

test("blocks mismatched required capability", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        requiredCapability: "unrelated_capability"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(
    report.decisions[0].reason,
    "allocation_policy_mismatch"
  );
});

test("blocks mismatched required tool", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        requiredTool: "unapproved_tool"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(
    report.decisions[0].reason,
    "allocation_policy_mismatch"
  );
});

test("blocks mismatched required permission", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        requiredPermission: "publish"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(
    report.decisions[0].reason,
    "allocation_policy_mismatch"
  );
});

test("blocks assignment to a different agent", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        decision: "ready",
        assignedAgentId: "marketing_manager"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(
    report.decisions[0].reason,
    "assigned_agent_mismatch"
  );
});

test("requires owner approval for AI screenplay generation", () => {
  const decisions = createPolicyDecisions([
    {
      taskId: 2,
      taskType: "episode_screenplay_generate",
      agentId: "scriptwriter"
    }
  ]);

  const report = evaluateAgentTaskAllocationReadiness({
    decisions
  });

  const result = report.decisions[0];

  assert.equal(
    result.readiness,
    "owner_approval_required"
  );
  assert.equal(result.readyForAssignment, false);
  assert.equal(result.requiresOwnerApproval, true);
  assert.equal(result.reason, "owner_approval_required");
  assert.equal(result.risk, "potential_ai_cost");
});

test("does not mark ineligible decisions as ready", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        eligible: false,
        decision: "reassignment_required"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(report.decisions[0].readyForAssignment, false);
});

test("does not mark blocked decisions as ready", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      createDecision({
        eligible: false,
        decision: "blocked"
      })
    ]
  });

  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(report.decisions[0].readyForAssignment, false);
});

test("evaluates a mixed set of allocation decisions", () => {
  const decisions = createPolicyDecisions([
    {
      taskId: 1,
      taskType: "episode_outline_draft"
    },
    {
      taskId: 2,
      taskType: "episode_screenplay_generate",
      agentId: "scriptwriter"
    },
    {
      taskId: 3,
      taskType: "unknown_operation"
    }
  ]);

  const report = evaluateAgentTaskAllocationReadiness({
    decisions
  });

  assert.equal(report.summary.totalTasks, 3);
  assert.equal(report.summary.readyTasks, 1);
  assert.equal(report.summary.approvalRequiredTasks, 1);
  assert.equal(report.summary.blockedTasks, 1);
});

test("returns accurate summary for an empty decision list", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: []
  });

  assert.deepEqual(report.summary, {
    totalTasks: 0,
    readyTasks: 0,
    approvalRequiredTasks: 0,
    blockedTasks: 0
  });
});

test("does not mutate input decisions", () => {
  const decisions = [
    createDecision(),
    ...createPolicyDecisions([
      {
        taskId: 2,
        taskType: "episode_screenplay_generate",
        agentId: "scriptwriter"
      }
    ])
  ];

  const original = structuredClone(decisions);

  evaluateAgentTaskAllocationReadiness({
    decisions
  });

  assert.deepEqual(decisions, original);
});

test("returns a valid generation timestamp", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: []
  });

  assert.equal(
    Number.isNaN(Date.parse(report.generatedAt)),
    false
  );
});

test("never enables automatic assignment or execution", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [createDecision()]
  });

  assert.deepEqual(report.safety, {
    readOnly: true,
    automaticAssignment: false,
    automaticExecution: false,
    automaticPriorityChanges: false,
    paidAiEnabled: false,
    externalAiCallsEnabled: false,
    ownerApprovalRequiredForRestrictedTasks: true
  });
});

console.log("Agent Task Allocation Readiness tests passed.");
console.log("Capability, tool, permission and approval checks completed.");
console.log("No database writes, assignments, execution or AI calls were performed.");
