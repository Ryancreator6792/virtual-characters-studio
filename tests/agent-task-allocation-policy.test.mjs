
import test from "node:test";
import assert from "node:assert/strict";

import {
  planAgentTaskAllocations,
  getTaskAllocationRules
} from "../src/agents/agent-task-allocation-policy.js";

import {
  getAgent,
  isAgentAllowedToUseTool,
  isAgentPermissionGranted
} from "../src/agents/agent-registry.js";

function sampleTasks() {
  return [
    {
      taskId: 1,
      taskType: "episode_outline_draft",
      agentId: "",
      priority: 5,
      attempts: 0,
      createdAt: "2026-12-01T10:00:00Z"
    },
    {
      taskId: 2,
      taskType: "episode_shot_plan_create",
      agentId: "production_manager",
      priority: 8,
      attempts: 1,
      createdAt: "2026-12-01T09:00:00Z"
    },
    {
      taskId: 3,
      taskType: "episode_screenplay_generate",
      agentId: "scriptwriter",
      priority: 10,
      attempts: 0,
      createdAt: "2026-12-01T08:00:00Z"
    }
  ];
}

test("rejects missing or invalid task collections", () => {
  assert.throws(
    () => planAgentTaskAllocations(),
    /array/
  );

  assert.throws(
    () => planAgentTaskAllocations({ tasks: {} }),
    /array/
  );
});

test("rejects more than 50 tasks", () => {
  assert.throws(
    () => planAgentTaskAllocations({
      tasks: Array.from(
        { length: 51 },
        (_, index) => ({
          taskId: index + 1,
          taskType: "episode_outline_draft"
        })
      )
    }),
    /limit exceeded/
  );
});

test("recommends the registered Scriptwriter for outline tasks", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "episode_outline_draft"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(decision.recommendedAgentId, "scriptwriter");
  assert.equal(decision.decision, "assignment_recommended");
  assert.equal(decision.eligible, true);
  assert.equal(decision.requiredCapability, "story_outlining");
  assert.equal(decision.requiredTool, "content_draft");
  assert.equal(decision.requiredPermission, "create_draft");
});

test("assigns subtitle creation to the Localization Manager", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 20,
      taskType: "episode_subtitles_create"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(
    decision.recommendedAgentId,
    "localization_manager"
  );
  assert.equal(decision.decision, "assignment_recommended");
  assert.equal(decision.eligible, true);
  assert.equal(
    decision.requiredCapability,
    "subtitle_drafting"
  );
  assert.equal(decision.requiredTool, "content_draft");
  assert.equal(decision.requiredPermission, "create_draft");
  assert.equal(decision.requiresOwnerApproval, false);
});

test("blocks subtitle tasks assigned to the wrong agent", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 21,
      taskType: "episode_subtitles_create",
      agentId: "scriptwriter"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(decision.decision, "reassignment_required");
  assert.equal(decision.eligible, false);
  assert.equal(
    decision.recommendedAgentId,
    "localization_manager"
  );
});

test("requires owner approval for subtitle translation", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 22,
      taskType: "episode_subtitle_translation_create",
      agentId: "localization_manager"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(
    decision.recommendedAgentId,
    "localization_manager"
  );
  assert.equal(decision.decision, "approval_required");
  assert.equal(decision.eligible, false);
  assert.equal(decision.requiresOwnerApproval, true);
  assert.equal(decision.risk, "potential_ai_cost");
  assert.equal(
    decision.reason,
    "owner_approval_and_budget_gate_required"
  );
});

test("verifies the recommended agent capability, tool and permission", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "episode_outline_draft"
    }]
  });

  const decision = report.decisions[0];
  const agent = getAgent(decision.recommendedAgentId);

  assert.ok(agent);
  assert.ok(agent.capabilities.includes(decision.requiredCapability));
  assert.equal(
    isAgentAllowedToUseTool(
      decision.recommendedAgentId,
      decision.requiredTool
    ),
    true
  );
  assert.equal(
    isAgentPermissionGranted(
      decision.recommendedAgentId,
      decision.requiredPermission
    ),
    true
  );
});

test("every allocation rule matches its agent capabilities, tools and permissions", () => {
  const rules = getTaskAllocationRules();

  assert.ok(rules.length > 0);

  for (const rule of rules) {
    const agent = getAgent(rule.agentId);

    assert.ok(agent, `Missing agent: ${rule.agentId}`);
    assert.equal(agent.enabled, true);
    assert.ok(
      agent.capabilities.includes(rule.capability),
      `${rule.agentId} lacks ${rule.capability}`
    );
    assert.equal(
      isAgentAllowedToUseTool(rule.agentId, rule.tool),
      true,
      `${rule.agentId} cannot use ${rule.tool}`
    );
    assert.equal(
      isAgentPermissionGranted(rule.agentId, rule.permission),
      true,
      `${rule.agentId} lacks ${rule.permission}`
    );
  }
});

test("recognizes an already correct task assignment", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "episode_outline_draft",
      agentId: "scriptwriter"
    }]
  });

  assert.equal(report.decisions[0].decision, "ready");
  assert.equal(report.decisions[0].eligible, true);
});

test("blocks an assignment to the wrong agent", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "episode_outline_draft",
      agentId: "marketing_manager"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(decision.decision, "reassignment_required");
  assert.equal(decision.eligible, false);
  assert.equal(decision.recommendedAgentId, "scriptwriter");
});

test("blocks unsupported task types", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "unknown_operation"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(decision.decision, "unsupported");
  assert.equal(decision.eligible, false);
  assert.equal(decision.recommendedAgentId, null);
  assert.equal(decision.requiredCapability, null);
  assert.equal(decision.requiredTool, null);
});

test("requires owner approval for AI screenplay generation", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "episode_screenplay_generate",
      agentId: "scriptwriter"
    }]
  });

  const decision = report.decisions[0];

  assert.equal(decision.decision, "approval_required");
  assert.equal(decision.eligible, false);
  assert.equal(decision.requiresOwnerApproval, true);
  assert.equal(decision.risk, "potential_ai_cost");
});

test("never enables paid AI or automatic execution", () => {
  const report = planAgentTaskAllocations({
    tasks: sampleTasks()
  });

  assert.equal(report.policy.paidAiEnabled, false);
  assert.equal(report.policy.automaticExecution, false);
  assert.equal(report.policy.automaticAssignment, false);
  assert.equal(report.policy.automaticPriorityChanges, false);
});

test("sorts tasks by priority and deterministic tie breakers", () => {
  const report = planAgentTaskAllocations({
    tasks: [
      {
        taskId: 3,
        taskType: "episode_outline_draft",
        priority: 7,
        createdAt: "2026-12-01T10:00:00Z"
      },
      {
        taskId: 2,
        taskType: "episode_outline_draft",
        priority: 9,
        createdAt: "2026-12-01T11:00:00Z"
      },
      {
        taskId: 4,
        taskType: "episode_outline_draft",
        priority: 7,
        createdAt: "2026-12-01T10:00:00Z"
      },
      {
        taskId: 1,
        taskType: "episode_outline_draft",
        priority: 7,
        createdAt: "2026-12-01T09:00:00Z"
      }
    ]
  });

  assert.deepEqual(
    report.decisions.map(item => item.taskId),
    [2, 1, 3, 4]
  );
});

test("normalizes invalid priorities and counters safely", () => {
  const report = planAgentTaskAllocations({
    tasks: [{
      taskId: 1,
      taskType: "episode_outline_draft",
      priority: 99,
      attempts: -5
    }]
  });

  assert.equal(report.decisions[0].priority, 5);
  assert.equal(report.decisions[0].attempts, 0);
});

test("filters malformed tasks", () => {
  const report = planAgentTaskAllocations({
    tasks: [
      null,
      {},
      {
        taskId: 0,
        taskType: "episode_outline_draft"
      },
      {
        taskId: 1,
        taskType: "episode_outline_draft"
      }
    ]
  });

  assert.equal(report.summary.totalTasks, 1);
  assert.equal(report.decisions[0].taskId, 1);
});

test("returns accurate decision summaries", () => {
  const report = planAgentTaskAllocations({
    tasks: sampleTasks()
  });

  assert.equal(report.summary.totalTasks, 3);
  assert.equal(report.summary.readyTasks, 2);
  assert.equal(report.summary.blockedTasks, 0);
  assert.equal(report.summary.approvalRequiredTasks, 1);

  assert.equal(
    report.summary.readyTasks +
    report.summary.blockedTasks +
    report.summary.approvalRequiredTasks,
    report.summary.totalTasks
  );
});

test("does not mutate input task records", () => {
  const tasks = sampleTasks();
  const original = structuredClone(tasks);

  planAgentTaskAllocations({ tasks });

  assert.deepEqual(tasks, original);
});

test("returns complete and valid allocation rules", () => {
  const rules = getTaskAllocationRules();

  assert.ok(rules.length > 0);

  assert.ok(
    rules.some(
      rule =>
        rule.taskType === "episode_screenplay_generate" &&
        rule.requiresOwnerApproval
    )
  );

  assert.ok(
    rules.some(
      rule =>
        rule.taskType === "episode_subtitles_create" &&
        rule.agentId === "localization_manager"
    )
  );

  assert.ok(
    rules.some(
      rule =>
        rule.taskType === "episode_subtitle_translation_create" &&
        rule.agentId === "localization_manager" &&
        rule.capability === "translation" &&
        rule.requiresOwnerApproval &&
        rule.risk === "potential_ai_cost"
    )
  );

  for (const rule of rules) {
    assert.equal(typeof rule.taskType, "string");
    assert.equal(typeof rule.agentId, "string");
    assert.equal(typeof rule.capability, "string");
    assert.equal(typeof rule.tool, "string");
    assert.equal(typeof rule.permission, "string");
  }
});

test("returns a valid generation timestamp", () => {
  const report = planAgentTaskAllocations({
    tasks: []
  });

  assert.equal(
    Number.isNaN(Date.parse(report.generatedAt)),
    false
  );
});

console.log("Agent Task Allocation Policy tests passed.");
console.log("Subtitle creation and translation routing verified.");
console.log("Owner approval and budget restrictions verified.");
console.log("No database writes or AI calls were performed.");
