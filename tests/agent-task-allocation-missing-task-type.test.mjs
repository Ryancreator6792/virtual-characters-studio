import test from "node:test";
import assert from "node:assert/strict";

import {
  planAgentTaskAllocations
} from "../src/agents/agent-task-allocation-policy.js";

import {
  evaluateAgentTaskAllocationReadiness
} from "../src/agents/agent-task-allocation-readiness.js";

test("preserves queued tasks with an empty task type as unsupported decisions", () => {
  const report = planAgentTaskAllocations({
    tasks: [
      {
        taskId: 41,
        taskType: "",
        agentId: "scriptwriter",
        priority: 8
      },
      {
        taskId: 42,
        taskType: "episode_outline_draft",
        agentId: "",
        priority: 7
      }
    ]
  });

  assert.equal(report.summary.totalTasks, 2);
  assert.equal(report.summary.blockedTasks, 1);
  assert.equal(report.summary.readyTasks, 1);
  assert.equal(report.decisions[0].taskId, 41);
  assert.equal(report.decisions[0].decision, "unsupported");
  assert.equal(report.decisions[0].eligible, false);
  assert.equal(report.decisions[0].reason, "missing_task_type");
});

test("readiness preserves and blocks a decision missing its task type", () => {
  const report = evaluateAgentTaskAllocationReadiness({
    decisions: [
      {
        taskId: 51,
        taskType: "",
        decision: "unsupported",
        eligible: false,
        recommendedAgentId: null,
        requiredCapability: null,
        requiredTool: null,
        requiredPermission: null,
        assignedAgentId: "scriptwriter",
        requiresOwnerApproval: false
      }
    ]
  });

  assert.equal(report.summary.totalTasks, 1);
  assert.equal(report.summary.blockedTasks, 1);
  assert.equal(report.decisions[0].readiness, "blocked");
  assert.equal(report.decisions[0].readyForAssignment, false);
  assert.equal(report.decisions[0].reason, "missing_task_type");
});

console.log("Missing task type allocation coverage tests passed.");
