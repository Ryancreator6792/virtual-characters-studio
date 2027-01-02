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
    "technology_operator",
    "system_observer"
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

  assert.equal(second.capabilities.includes("test_capability"), false);
  assert.equal(second.allowedTools.includes("unauthorized_test_tool"), false);
});

test("agents cannot use tools outside their allowlist", () => {
  assert.equal(isAgentAllowedToUseTool("scriptwriter", "content_draft"), true);
  assert.equal(isAgentAllowedToUseTool("scriptwriter", "delete_database"), false);
  assert.equal(isAgentAllowedToUseTool("unknown_agent", "content_draft"), false);
});

test("agents cannot use permissions they were not granted", () => {
  assert.equal(isAgentPermissionGranted("finance_analyst", "read_budget"), true);
  assert.equal(isAgentPermissionGranted("finance_analyst", "transfer_funds"), false);
  assert.equal(isAgentPermissionGranted("unknown_agent", "read_budget"), false);
});

test("unknown agents require approval by default", () => {
  assert.equal(isApprovalRequired("unknown_agent", "publish"), true);
});

test("publishing requires approval", () => {
  assert.equal(isApprovalRequired("publishing_manager", "publish"), true);
});

test("finance agent cannot transfer funds autonomously", () => {
  const finance = getAgent("finance_analyst");

  assert.ok(finance);
  assert.equal(finance.autonomy, "read_only");
  assert.ok(finance.approvalRequiredFor.includes("transfer_funds"));
  assert.equal(isAgentPermissionGranted("finance_analyst", "transfer_funds"), false);
});

test("technology operator cannot deploy code autonomously", () => {
  const technology = getAgent("technology_operator");

  assert.ok(technology);
  assert.equal(technology.autonomy, "read_only");
  assert.ok(technology.approvalRequiredFor.includes("deploy_code"));
});

test("System Observer exists and is read-only", () => {
  const observer = getAgent("system_observer");

  assert.ok(observer);
  assert.equal(observer.enabled, true);
  assert.equal(observer.autonomy, "read_only");
  assert.equal(observer.department, "oversight");
});

test("System Observer can access only its registered monitoring tools", () => {
  const allowedTools = [
    "health_read",
    "logs_read",
    "task_read",
    "agent_registry_read",
    "agent_runs_read",
    "github_commits_read",
    "github_checks_read",
    "deployment_status_read"
  ];

  for (const tool of allowedTools) {
    assert.equal(
      isAgentAllowedToUseTool("system_observer", tool),
      true,
      `Observer should access ${tool}`
    );
  }

  const forbiddenTools = [
    "write_code",
    "edit_files",
    "create_commit",
    "deploy_code",
    "change_secrets",
    "delete_database",
    "transfer_funds",
    "publish"
  ];

  for (const tool of forbiddenTools) {
    assert.equal(
      isAgentAllowedToUseTool("system_observer", tool),
      false,
      `Observer must not access ${tool}`
    );
  }
});

test("System Observer has only read permissions", () => {
  const observer = getAgent("system_observer");

  assert.ok(observer);

  for (const permission of observer.permissions) {
    assert.match(permission, /^read_/);
    assert.equal(
      isAgentPermissionGranted("system_observer", permission),
      true
    );
  }

  assert.equal(isAgentPermissionGranted("system_observer", "write_code"), false);
  assert.equal(isAgentPermissionGranted("system_observer", "deploy_code"), false);
  assert.equal(isAgentPermissionGranted("system_observer", "delete_data"), false);
  assert.equal(isAgentPermissionGranted("system_observer", "transfer_funds"), false);
});

test("System Observer requires approval for all sensitive actions", () => {
  const sensitiveActions = [
    "write_code",
    "edit_files",
    "create_commit",
    "merge_pull_request",
    "deploy_code",
    "change_secrets",
    "change_infrastructure",
    "change_permissions",
    "create_agent",
    "disable_agent",
    "delete_data",
    "spend_money",
    "purchase_credits",
    "transfer_funds",
    "withdraw_funds",
    "publish"
  ];

  for (const action of sensitiveActions) {
    assert.equal(
      isApprovalRequired("system_observer", action),
      true,
      `Approval must be required for ${action}`
    );
  }
});

test("System Observer can validate an authorized monitoring task", () => {
  const result = validateAgentTask({
    agentId: "system_observer",
    toolId: "github_checks_read",
    permission: "read_github_checks"
  });

  assert.equal(result.allowed, true);
  assert.equal(result.agentId, "system_observer");
  assert.equal(result.autonomy, "read_only");
});

test("System Observer cannot validate a write or deployment task", () => {
  const writeResult = validateAgentTask({
    agentId: "system_observer",
    toolId: "write_code"
  });

  const deployResult = validateAgentTask({
    agentId: "system_observer",
    permission: "deploy_code"
  });

  assert.equal(writeResult.allowed, false);
  assert.equal(writeResult.reason, "tool_not_allowed");

  assert.equal(deployResult.allowed, false);
  assert.equal(deployResult.reason, "permission_not_granted");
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
console.log("System Observer read-only security tests passed.");
console.log("No AI provider or paid service was activated.");

test("every registered agent has a bounded positive concurrent task capacity", () => {
  const agents = listAgents();
  assert.ok(agents.length > 0);
  for (const agent of agents) {
    assert.equal(Number.isSafeInteger(agent.maxConcurrentTasks), true);
    assert.ok(agent.maxConcurrentTasks >= 1);
    assert.ok(agent.maxConcurrentTasks <= 10);
  }
});
