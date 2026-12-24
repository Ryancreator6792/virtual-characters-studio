import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { inspectDurableTaskRecovery } from "../src/agents/agent-task-recovery-inspection.js";
import { digestOwnerManualResumeInspection } from "../src/agents/owner-manual-resume-authorization-issuance.js";
import { consumeFreshOwnerManualResumeAuthorization } from "../src/agents/owner-manual-resume-authorization-consumption.js";

const now = new Date("2026-12-22T16:00:30.000Z");
const principal = Object.freeze({ authenticated: true, type: "owner", id: "owner" });
const task = {
  id: 73, agent_role: "scriptwriter", task_type: "episode_outline_draft",
  status: "queued", recovery_state: "none",
  attempts: 0, next_attempt_at: null, lease_generation: 4,
  lease_expires_at: null, lease_token: null, stage_key: null, stage_version: null,
  checkpoint_json: null, recovery_transition_id: null,
  created_at: "2026-12-22T15:00:00.000Z",
  updated_at: "2026-12-22T16:00:00.000Z"
};

function makeDb({ taskOverrides = {}, expiresAt = "2026-12-22T16:10:00.000Z", revokedAt = null, consumedAt = null } = {}) {
  const currentTask = { ...task, ...taskOverrides };
  const calls = [];
  let digest = "a".repeat(64);
  const statements = [];
  const db = {
    calls, statements,
    setDigest(value) { digest = value; },
    getDigest() { return digest; },
    prepare(sql) {
      calls.push({ type: "prepare", sql });
      return {
        bind(...values) {
          calls.push({ type: "bind", sql, values });
          return { sql, values,
            async first() {
              if (sql.includes("FROM owner_manual_resume_authorizations")) {
                return {
                  authorization_id: "manual-resume-auth-0001", owner_id: "owner",
                  task_id: 73, scope: "manual_resume", inspection_digest: digest,
                  issued_at: "2026-12-22T16:00:00.000Z", expires_at: expiresAt,
                  revoked_at: revokedAt, consumed_at: consumedAt
                };
              }
              if (sql.includes("SELECT id, agent_role, task_type")) {
                return { ...currentTask, has_lease_token: currentTask.lease_token ? 1 : 0 };
              }
              if (sql.includes("SELECT id, status, recovery_state, lease_generation, updated_at")) {
                return { id: currentTask.id, status: currentTask.status,
                  recovery_state: currentTask.recovery_state,
                  lease_generation: currentTask.lease_generation,
                  updated_at: currentTask.updated_at };
              }
              if (sql.includes("SELECT id, agent_role, status") || sql.includes("SELECT id,agent_role,status")) return currentTask;
              if (sql.includes("FROM agent_task_reconciliation_leases")) return null;
              return null;
            },
            async all() {
              if (sql.includes("FROM agent_task_effect_events")) return { results: [] };
              if (sql.includes("FROM agent_task_effects")) return { results: [] };
              if (sql.includes("FROM agent_task_recovery_audit")) return { results: [] };
              if (sql.includes("FROM owner_reconciliation_approvals")) return { results: [] };
              if (sql.includes("FROM owner_reconciliation_resolution_commits")) return { results: [] };
              if (sql.includes("FROM agent_tasks")) return { results: [currentTask] };
              return { results: [] };
            }
          };
        }
      };
    },
    async batch(items) {
      statements.push(...items.map(item => ({ sql: item.sql, values: item.values })));
      return items.map(() => ({ meta: { changes: 1 } }));
    }
  };
  return db;
}

async function bindAuthorizationDigest(db) {
  const inspection = await inspectDurableTaskRecovery({ db, taskId: 73, now });
  db.setDigest(await digestOwnerManualResumeInspection(inspection, webcrypto));
}

test("consumes only after a fresh matching inspection and atomically fences the exact task snapshot", async () => {
  const db = makeDb();
  await bindAuthorizationDigest(db);
  const result = await consumeFreshOwnerManualResumeAuthorization({
    db, principal, authorizationId: "manual-resume-auth-0001",
    taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.consumed, true);
  assert.equal(result.auditRecorded, true);
  assert.equal(result.taskResumed, false);
  assert.equal(result.taskExecution, false);
  assert.equal(result.queueDispatch, false);
  assert.equal(result.providerInvocation, false);
  assert.equal(db.statements.length, 2);
  assert.match(db.statements[0].sql, /EXISTS \(SELECT 1 FROM agent_tasks/);
  assert.deepEqual(db.statements[0].values.slice(-5), [
    73, "queued", "none", 4, "2026-12-22T16:00:00.000Z"
  ]);
});

test("rejects changed recovery evidence without consuming the authorization", async () => {
  const db = makeDb();
  await bindAuthorizationDigest(db);
  const changedDb = makeDb({ taskOverrides: { updated_at: "2026-12-22T16:00:01.000Z" } });
  changedDb.setDigest(db.getDigest());
  const result = await consumeFreshOwnerManualResumeAuthorization({
    db: changedDb, principal, authorizationId: "manual-resume-auth-0001",
    taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.consumed, false);
  assert.equal(result.reason, "recovery_evidence_changed");
  assert.equal(changedDb.statements.length, 0);
});

test("rejects expired or revoked authorizations before recovery inspection", async () => {
  const expired = makeDb({ expiresAt: "2026-12-22T16:00:30.000Z" });
  const expiredResult = await consumeFreshOwnerManualResumeAuthorization({
    db: expired, principal, authorizationId: "manual-resume-auth-0001",
    taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(expiredResult.consumed, false);
  assert.equal(expiredResult.reason, "authorization_not_current");
  assert.equal(expired.calls.some(call => call.type === "batch"), false);

  const revoked = makeDb({ revokedAt: "2026-12-22T16:00:20.000Z" });
  const revokedResult = await consumeFreshOwnerManualResumeAuthorization({
    db: revoked, principal, authorizationId: "manual-resume-auth-0001",
    taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(revokedResult.consumed, false);
  assert.equal(revokedResult.reason, "authorization_not_current");
});

test("rejects non-owner before reading storage", async () => {
  const db = makeDb();
  const result = await consumeFreshOwnerManualResumeAuthorization({
    db, principal: { authenticated: true, type: "owner", id: "untrusted" },
    authorizationId: "manual-resume-auth-0001", taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.consumed, false);
  assert.equal(result.reason, "verified_owner_required");
  assert.equal(db.calls.length, 0);
});
