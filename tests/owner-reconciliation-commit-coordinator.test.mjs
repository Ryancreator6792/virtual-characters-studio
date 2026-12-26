import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { commitOwnerReconciliationForOwner } from "../src/agents/owner-reconciliation-commit-coordinator.js";

test("rejects missing trusted Access context before touching reconciliation storage", async () => {
  let queries = 0;
  const db = { prepare() { queries += 1; throw new Error("storage must not be touched"); } };
  const result = await commitOwnerReconciliationForOwner({
    db,
    taskId: 1,
    effectId: 1,
    approvalId: "approval-identifier-0001",
    resolution: "not_applied"
  });
  assert.equal(result.committed, false);
  assert.equal(result.reason, "access_required");
  assert.equal(result.status, 401);
  assert.equal(result.taskResumed, false);
  assert.equal(result.providerInvoked, false);
  assert.equal(queries, 0);
});

test("rejects a non-owner identity from Access before reading task or approval records", async () => {
  let queries = 0;
  const db = { prepare() { queries += 1; throw new Error("storage must not be touched"); } };
  const result = await commitOwnerReconciliationForOwner({
    access: { async getIdentity() { return { email: "not-the-owner@example.invalid" }; } },
    expectedEmail: "owner@example.invalid",
    db,
    taskId: 1,
    effectId: 1,
    approvalId: "approval-identifier-0001",
    resolution: "not_applied"
  });
  assert.equal(result.committed, false);
  assert.equal(result.reason, "owner_identity_mismatch");
  assert.equal(result.status, 403);
  assert.equal(queries, 0);
});

test("rejects missing owner configuration without touching reconciliation storage", async () => {
  let queries = 0;
  const db = { prepare() { queries += 1; throw new Error("storage must not be touched"); } };
  const result = await commitOwnerReconciliationForOwner({
    access: { async getIdentity() { return { email: "owner@example.invalid" }; } },
    db,
    taskId: 1,
    effectId: 1,
    approvalId: "approval-identifier-0001",
    resolution: "not_applied"
  });
  assert.equal(result.committed, false);
  assert.equal(result.reason, "owner_identity_not_configured");
  assert.equal(result.status, 503);
  assert.equal(queries, 0);
});

test("rejects invalid resolution before any database query", async () => {
  let queries = 0;
  const db = { prepare() { queries += 1; throw new Error("storage must not be queried"); }, batch() { throw new Error("storage must not be batched"); } };
  await assert.rejects(() => commitOwnerReconciliationForOwner({
    access: { async getIdentity() { return { email: "owner@example.invalid" }; } },
    expectedEmail: "owner@example.invalid",
    db,
    taskId: 1,
    effectId: 1,
    approvalId: "approval-identifier-0001",
    resolution: "retry"
  }), /resolution must be applied or not_applied/);
  assert.equal(queries, 0);
});

test("coordinator remains isolated from routes, executors, queues, cron, and provider adapters", async () => {
  const source = await readFile(new URL("../src/agents/owner-reconciliation-commit-coordinator.js", import.meta.url), "utf8");
  assert.match(source, /resolveOwnerAccessPrincipal/);
  assert.match(source, /verifyAgentTaskRecoveryEvidence/);
  assert.match(source, /evaluateOwnerReconciliationAuthorization/);
  assert.match(source, /claimAgentTaskReconciliationLease/);
  assert.match(source, /commitOwnerReconciliationResolution/);
  assert.match(source, /findOwnerReconciliationCommitReceipt/);
  const imports = [...source.matchAll(/from "([^"]+)";/g)].map(match => match[1]).sort();
  assert.deepEqual(imports, [
    "../companion/owner-access-identity.js",
    "./agent-task-reconciliation-lease-store.js",
    "./agent-task-recovery-evidence-integrity.js",
    "./owner-reconciliation-atomic-commit.js",
    "./owner-reconciliation-authorization-policy.js"
  ].sort());
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /fetch\s*\(|\.send\s*\(/);
});

console.log("Owner reconciliation commit coordinator boundary tests passed.");
