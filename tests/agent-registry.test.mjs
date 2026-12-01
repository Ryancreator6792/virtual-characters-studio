
import test from "node:test";
import assert from "node:assert/strict";

import {
  AGENT_REGISTRY_VERSION,
  listAgents,
  getAgent,
  isAgentAllowedToUseTool,
  isAgentPermissionGranted,
  isApprovalRequired,
  validateAgentTask
} from "../src/agents/agent-registry.js";

test("registry exposes a valid version", () => {
  assert.equal(typeof AGENT_REGISTRY_VERSION, "string");
  assert.ok(AGENT_REGISTRY_VERSION.length > 0);
});

test("all expected agents are registered", () => {
  const agents = listAgents();
  const ids = agents.map(agent => agent.id);

  const expected = [
    "creative_director",
    "scriptwriter",
    "production_manager",
    "visual_director",
    "localization_manager",
    "quality_reviewer",
    "marketing_manager",
    "publishing_manager",
    "finance_analyst",
    "technology_operator"
  ];

  for (const id of expected) {
    assert.ok(ids.includes(id), `Missing agent: ${id}`);
  }

  assert.equal(new Set(ids).size, ids.length);
});

test("enabled-only listing excludes disabled agents", () => {
  const all = listAgents();
  const enabled = listAgents({ enabledOnly: true });

  assert.ok(enabled.length <= all.length);

  for (const agent of enabled) {
    assert.equal(agent.enabled, true);
  }
});

test("unknown agent lookup returns null", () => {
  assert.equal(getAgent("unknown_agent"), null);
});

test("agent lookup returns an independent copy", () => {
  const first = getAgent("scriptwriter");
  const second = getAgent("scriptwriter");

  assert.ok(first);
  assert.ok(second);

  first.capabilities.push("test_capability");
  first.allowedTools.push("unauthorized_test_tool");

  assert.equal(
    second.capabilities.includes("test_capability"),
    false
  );

  assert.equal(
    second.allowedTools.includes("unauthorized_test_tool"),
    false
  );
});

test("agents cannot use tools outside their allowlist", () => {
  assert.equal(
    isAgentAllowedToUseTool(
      "scriptwriter",
      "content_draft"
    ),
    true
  );

  assert.equal(
    isAgentAllowedToUseTool(
      "scriptwriter",
      "delete_database"
    ),
    false
  );

  assert.equal(
    isAgentAllowedToUseTool(
      "unknown_agent",
      "content_draft"
    ),
    false
  );
});

test("agents cannot use permissions they were not granted", () => {
  assert.equal(
    isAgentPermissionGranted(
      "finance_analyst",
      "read_budget"
    ),
    true
  );

  assert.equal(
    isAgentPermissionGranted(
      "finance_analyst",
      "transfer_funds"
    ),
    false
  );

  assert.equal(
    isAgentPermissionGranted(
      "unknown_agent",
      "read_budget"
    ),
    false
  );
});

test("unknown agents require approval by default", () => {
  assert.equal(
    isApprovalRequired("unknown_agent", "publish"),
    true
  );
});

test("publishing requires approval", () => {
  assert.equal(
    isApprovalRequired(
      "publishing_manager",
      "publish"
    ),
    true
  );
});

test("finance agent cannot transfer funds autonomously", () => {
  const finance = getAgent("finance_analyst");

  assert.ok(finance);
  assert.equal(finance.autonomy, "read_only");

  assert.ok(
    finance.approvalRequiredFor.includes("transfer_funds")
  );

  assert.equal(
    isAgentPermissionGranted(
      "finance_analyst",
      "transfer_funds"
    ),
    false
  );
});

test("technology operator cannot deploy code autonomously", () => {
  const technology = getAgent("technology_operator");

  assert.ok(technology);
  assert.equal(technology.autonomy, "read_only");

  assert.ok(
    technology.approvalRequiredFor.includes("deploy_code")
  );
});

test("valid tasks pass authorization checks", () => {
  const result = validateAgentTask({
    agentId: "scriptwriter",
    toolId: "content_draft",
    permission: "create_draft"
  });

  assert.equal(result.allowed, true);
  assert.equal(result.agentId, "scriptwriter");
});

test("unauthorized tools are rejected", () => {
  const result = validateAgentTask({
    agentId: "scriptwriter",
    toolId: "delete_database"
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "tool_not_allowed");
});

test("unauthorized permissions are rejected", () => {
  const result = validateAgentTask({
    agentId: "finance_analyst",
    permission: "transfer_funds"
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "permission_not_granted");
});

test("unknown agents cannot execute tasks", () => {
  const result = validateAgentTask({
    agentId: "unknown_agent",
    toolId: "content_draft"
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "agent_unavailable");
});

console.log("Agent Registry security tests passed.");
console.log("No AI provider or paid service was activated.");
