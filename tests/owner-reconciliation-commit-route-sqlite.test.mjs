import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { webcrypto } from "node:crypto";

import { prepareAgentTaskEffect, transitionAgentTaskEffect } from "../src/agents/agent-task-effect-journal-store.js";
import { verifyAgentTaskRecoveryEvidence } from "../src/agents/agent-task-recovery-evidence-integrity.js";
import { handleOwnerReconciliationCommitRoute } from "../src/companion/owner-reconciliation-commit-route.js";

const fixtureNow = "2026-12-26T10:00:00.000Z";
const workerToken = "worker-reconciliation-route-fixture-token";
const operationKey = "route-fixture:operation";
const requestFingerprint = "a".repeat(64);
const routeUrl = "https://vcs.example/api/companion/owner/reconciliation/commit";
const access = { async getIdentity() { return { email: "owner@example.invalid" }; } };

function createRouteFixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");

  const migrationRoot = new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/", import.meta.url);
  for (const file of [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0007_durable_agent_task_queue_inbox.sql",
    "0008_durable_agent_task_effect_journal.sql",
    "0009_durable_task_recovery_audit.sql"
  ]) {
    sqlite.exec(fs.readFileSync(new URL(file, migrationRoot), "utf8"));
  }
  sqlite.exec(fs.readFileSync(new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url), "utf8"));
  for (const file of [
    "0011_durable_reconciliation_lease.sql",
    "0012_reconciliation_lease_lifecycle_audit.sql",
    "0013_reconciliation_effect_resolution_audit.sql",
    "0014_owner_reconciliation_approval_consumption.sql",
    "0015_owner_reconciliation_atomic_commit.sql"
  ]) {
    sqlite.exec(fs.readFileSync(new URL("../migrations/" + file, import.meta.url), "utf8"));
  }

  sqlite.prepare(`
    UPDATE agent_tasks
    SET agent_role = 'system_observer', status = 'processing', recovery_state = 'ready',
        attempts = 1, lease_token = ?, lease_generation = 4,
        lease_expires_at = '2026-12-26T10:05:00.000Z'
    WHERE id = 102
  `).run(workerToken);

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
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };

  return { sqlite, db };
}

async function seedApprovedUnknownEffect({ sqlite, db }) {
  const prepared = await prepareAgentTaskEffect({
    db,
    taskId: 102,
    operationKey,
    operationType: "provider.request",
    requestFingerprint,
    attemptGeneration: 4,
    leaseToken: workerToken,
    provider: "synthetic-provider",
    now: fixtureNow
  });

  await transitionAgentTaskEffect({
    db,
    taskId: 102,
    effectId: prepared.effect.id,
    leaseToken: workerToken,
    leaseGeneration: 4,
    expectedState: "prepared",
    nextState: "dispatching",
    now: "2026-12-26T10:00:01.000Z"
  });
  await transitionAgentTaskEffect({
    db,
    taskId: 102,
    effectId: prepared.effect.id,
    leaseToken: workerToken,
    leaseGeneration: 4,
    expectedState: "dispatching",
    nextState: "unknown",
    errorClass: "synthetic_response_lost",
    now: "2026-12-26T10:00:02.000Z"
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
  `).run("e".repeat(32), "2026-12-26T10:00:03.000Z");

  const evidence = await verifyAgentTaskRecoveryEvidence({ db, taskId: 102 });
  assert.equal(evidence.verified, true, JSON.stringify(evidence.issues));
  const digest = await webcrypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(evidence.fingerprintInput)
  );
  const evidenceDigest = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const approvalId = "route-reconciliation-approval-0001";

  sqlite.prepare(`
    INSERT INTO owner_reconciliation_approvals
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, expires_at, created_at)
    VALUES (?, 'owner', 102, ?, 'applied', ?, ?, ?, '2099-12-31T23:59:59.000Z', ?)
  `).run(approvalId, prepared.effect.id, operationKey, requestFingerprint, evidenceDigest, fixtureNow);

  return { taskId: 102, effectId: prepared.effect.id, approvalId, resolution: "applied" };
}

function createRequest(input) {
  return new Request(routeUrl, {
    method: "POST",
    headers: {
      Origin: "https://vcs.example",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(input)
  });
}

test("owner reconciliation HTTP route commits through the coordinator and replays one immutable receipt", async () => {
  const { sqlite, db } = createRouteFixture();
  try {
    const input = await seedApprovedUnknownEffect({ sqlite, db });
    const env = { OWNER_ACCESS_EMAIL: "owner@example.invalid", DB: db };

    const firstResponse = await handleOwnerReconciliationCommitRoute(createRequest(input), env, access);
    const first = await firstResponse.json();
    assert.equal(firstResponse.status, 200, JSON.stringify(first));
    assert.equal(first.success, true);
    assert.equal(first.commit.taskId, input.taskId);
    assert.equal(first.commit.effectId, input.effectId);
    assert.equal(first.commit.resolution, "applied");
    assert.equal(first.commit.state, "reconciled_applied");
    assert.equal(first.commit.replayed, false);
    assert.equal(first.safety.ownerAuthenticated, true);
    assert.equal(first.safety.approvalConsumed, true);
    assert.equal(first.safety.taskResumed, false);
    assert.equal(first.safety.retryScheduled, false);
    assert.equal(first.safety.queuePublished, false);
    assert.equal(first.safety.providerInvoked, false);

    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id = ?").get(input.effectId).state, "reconciled_applied");
    assert.equal(sqlite.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = ?").get(input.taskId).status, "failed");
    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id = ?").get(input.approvalId).consumed_at !== null, true);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_resolution_commits").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'effect_resolved'").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_outbox").get().count, 0);

    const replayResponse = await handleOwnerReconciliationCommitRoute(createRequest(input), env, access);
    const replay = await replayResponse.json();
    assert.equal(replayResponse.status, 200, JSON.stringify(replay));
    assert.equal(replay.success, true);
    assert.equal(replay.commit.replayed, true);
    assert.equal(replay.commit.reconciliationEventId, first.commit.reconciliationEventId);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_resolution_commits").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'effect_resolved'").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_outbox").get().count, 0);
  } finally {
    sqlite.close();
  }
});


test("concurrent owner HTTP submissions produce at most one durable reconciliation commit", async () => {
  const { sqlite, db } = createRouteFixture();
  try {
    const input = await seedApprovedUnknownEffect({ sqlite, db });
    const env = { OWNER_ACCESS_EMAIL: "owner@example.invalid", DB: db };

    const responses = await Promise.all([
      handleOwnerReconciliationCommitRoute(createRequest(input), env, access),
      handleOwnerReconciliationCommitRoute(createRequest(input), env, access)
    ]);
    const results = await Promise.all(responses.map(async response => ({
      status: response.status,
      body: await response.json()
    })));

    const successes = results.filter(result => result.status === 200);
    assert.equal(successes.length >= 1, true, JSON.stringify(results));
    assert.equal(successes.filter(result => result.body.commit?.replayed === false).length, 1);
    assert.equal(successes.filter(result => result.body.commit?.replayed === true).length <= 1, true);
    assert.equal(results.every(result => result.status === 200 || result.status === 409), true,
      JSON.stringify(results));
    for (const rejected of results.filter(result => result.status === 409)) {
      assert.equal(rejected.body.safety.mutationPerformed, false);
      assert.equal(rejected.body.safety.taskResumed, false);
      assert.equal(rejected.body.safety.retryScheduled, false);
      assert.equal(rejected.body.safety.queuePublished, false);
      assert.equal(rejected.body.safety.providerInvoked, false);
    }

    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_resolution_commits").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'effect_resolved'").get().count, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit WHERE event_type = 'lease_claimed'").get().count, 1);
    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id = ?").get(input.approvalId).consumed_at !== null, true);
    assert.equal(sqlite.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = ?").get(input.taskId).status, "failed");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_outbox").get().count, 0);
  } finally {
    sqlite.close();
  }
});
