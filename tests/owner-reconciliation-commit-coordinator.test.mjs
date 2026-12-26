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

import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { webcrypto } from "node:crypto";
import { prepareAgentTaskEffect, transitionAgentTaskEffect } from "../src/agents/agent-task-effect-journal-store.js";
import { verifyAgentTaskRecoveryEvidence } from "../src/agents/agent-task-recovery-evidence-integrity.js";

const fixtureNow = "2026-12-26T10:00:00.000Z";
const workerToken = "worker-reconciliation-fixture-token-0001";
const operationKey = "coordinator:fixture:operation";
const requestFingerprint = "f".repeat(64);

function createCoordinatorFixture() {
  const sqlite = new DatabaseSync(":memory:");
  let loseCommitResponse = false;
  let batchCount = 0;
  sqlite.exec("PRAGMA foreign_keys = ON");
  const migrationRoot = new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/", import.meta.url);
  for (const file of [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0007_durable_agent_task_queue_inbox.sql",
    "0008_durable_agent_task_effect_journal.sql",
    "0009_durable_task_recovery_audit.sql"
  ]) sqlite.exec(fs.readFileSync(new URL(file, migrationRoot), "utf8"));
  sqlite.exec(fs.readFileSync(new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url), "utf8"));
  for (const file of [
    "0011_durable_reconciliation_lease.sql",
    "0012_reconciliation_lease_lifecycle_audit.sql",
    "0013_reconciliation_effect_resolution_audit.sql",
    "0014_owner_reconciliation_approval_consumption.sql",
    "0015_owner_reconciliation_atomic_commit.sql"
  ]) sqlite.exec(fs.readFileSync(new URL("../migrations/" + file, import.meta.url), "utf8"));

  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() { return sqlite.prepare(sql).get(...values) ?? null; },
            async all() { return { results: sqlite.prepare(sql).all(...values) }; },
            run() {
              const result = sqlite.prepare(sql).run(...values);
              return { meta: { changes: Number(result.changes) } };
            }
          };
        }
      };
    },
    async batch(statements) {
      batchCount += 1;
      sqlite.exec("BEGIN IMMEDIATE");
      let committed = false;
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec("COMMIT");
        committed = true;
        if (loseCommitResponse && batchCount === 2) {
          loseCommitResponse = false;
          throw new Error("synthetic response loss after durable commit");
        }
        return results;
      } catch (error) {
        if (!committed) sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };
  sqlite.prepare(`
    UPDATE agent_tasks
    SET agent_role = 'system_observer', status = 'processing', recovery_state = 'ready',
        attempts = 1, lease_token = ?, lease_generation = 4,
        lease_expires_at = '2026-12-26T10:05:00.000Z'
    WHERE id = 102
  `).run(workerToken);

  return { sqlite, db, loseNextCommitResponse() { loseCommitResponse = true; } };
}

async function seedCoordinatorApproval({ sqlite, db }) {
  const prepared = await prepareAgentTaskEffect({
    db, taskId: 102, operationKey, operationType: "provider.request",
    requestFingerprint, attemptGeneration: 4, leaseToken: workerToken,
    provider: "synthetic-provider", now: fixtureNow
  });
  await transitionAgentTaskEffect({
    db, taskId: 102, effectId: prepared.effect.id, leaseToken: workerToken,
    leaseGeneration: 4, expectedState: "prepared", nextState: "dispatching",
    now: "2026-12-26T10:00:01.000Z"
  });
  await transitionAgentTaskEffect({
    db, taskId: 102, effectId: prepared.effect.id, leaseToken: workerToken,
    leaseGeneration: 4, expectedState: "dispatching", nextState: "unknown",
    errorClass: "synthetic_response_lost", now: "2026-12-26T10:00:02.000Z"
  });
  sqlite.prepare(`
    UPDATE agent_tasks
    SET status = 'failed', recovery_state = 'awaiting_reconciliation',
        lease_token = NULL, lease_expires_at = NULL
    WHERE id = 102
  `).run();
  sqlite.prepare(`
    INSERT INTO agent_task_recovery_audit
      (event_id, task_id, agent_id, stage, decision, reason_code, observed_at)
    VALUES (?, 102, 'system_observer', 'recover', 'awaiting_reconciliation',
      'reconciliation_required', ?)
  `).run("d".repeat(32), "2026-12-26T10:00:03.000Z");

  const taskState = sqlite.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = 102").get();
  const effectState = sqlite.prepare("SELECT state, task_id, operation_key, request_fingerprint FROM agent_task_effects WHERE id = ?").get(prepared.effect.id);
  assert.deepEqual({ ...taskState }, { status: "failed", recovery_state: "awaiting_reconciliation" });
  assert.deepEqual({ ...effectState }, {
    state: "unknown", task_id: 102, operation_key: operationKey, request_fingerprint: requestFingerprint
  });
  const evidence = await verifyAgentTaskRecoveryEvidence({ db, taskId: 102 });
  assert.equal(evidence.verified, true, JSON.stringify(evidence.issues));
  const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(evidence.fingerprintInput));
  const evidenceDigest = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const approvalId = "coordinator-approval-0001";
  sqlite.prepare(`
    INSERT INTO owner_reconciliation_approvals
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, expires_at, created_at)
    VALUES (?, 'owner', 102, ?, 'applied', ?, ?, ?, '2026-12-26T10:10:00.000Z', ?)
  `).run(approvalId, prepared.effect.id, operationKey, requestFingerprint, evidenceDigest, fixtureNow);
  return { effectId: prepared.effect.id, approvalId };
}

test("owner coordinator commits a valid approval and recovers replay from the original evidence receipt", async () => {
  const { sqlite, db } = createCoordinatorFixture();
  try {
    const { effectId, approvalId } = await seedCoordinatorApproval({ sqlite, db });
    const args = {
      access: { async getIdentity() { return { email: "owner@example.invalid" }; } },
      expectedEmail: "owner@example.invalid",
      db,
      taskId: 102,
      effectId,
      approvalId,
      resolution: "applied",
      now: fixtureNow,
      clock: () => Date.parse(fixtureNow) + 4000,
      cryptoProvider: webcrypto
    };

    const first = await commitOwnerReconciliationForOwner(args);
    assert.equal(first.committed, true, JSON.stringify(first));
    assert.equal(first.replayed, false);
    assert.equal(first.state, "reconciled_applied");
    assert.equal(first.taskResumed, false);
    assert.equal(first.retryScheduled, false);
    assert.equal(first.providerInvoked, false);
    assert.equal(sqlite.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = 102").get().status, "failed");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_resolution_commits").get().count, 1);

    const replay = await commitOwnerReconciliationForOwner(args);
    assert.equal(replay.committed, true, JSON.stringify(replay));
    assert.equal(replay.replayed, true);
    assert.equal(replay.reconciliationEventId, first.reconciliationEventId);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_resolution_commits").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'effect_resolved'").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'lease_claimed'").get().count, 1);
  } finally {
    sqlite.close();
  }
});

test("owner coordinator recovers a committed transaction when the batch response is lost", async () => {
  const fixture = createCoordinatorFixture();
  const { sqlite, db } = fixture;
  try {
    const { effectId, approvalId } = await seedCoordinatorApproval({ sqlite, db });
    fixture.loseNextCommitResponse();
    const result = await commitOwnerReconciliationForOwner({
      access: { async getIdentity() { return { email: "owner@example.invalid" }; } },
      expectedEmail: "owner@example.invalid",
      db,
      taskId: 102,
      effectId,
      approvalId,
      resolution: "applied",
      now: fixtureNow,
      clock: () => Date.parse(fixtureNow) + 4000,
      cryptoProvider: webcrypto
    });
    assert.equal(result.committed, true, JSON.stringify(result));
    assert.equal(result.replayed, true);
    assert.equal(result.state, "reconciled_applied");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_resolution_commits").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'effect_resolved'").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'lease_claimed'").get().count, 1);
  } finally {
    sqlite.close();
  }
});
