import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { issueFreshOwnerManualResumeAuthorization } from "../src/agents/owner-manual-resume-authorization-issuance.js";

const now = new Date("2026-12-22T16:00:30.000Z");
const task = {
  id: 73, agent_role: "scriptwriter", status: "queued", recovery_state: "none",
  attempts: 0, next_attempt_at: null, lease_generation: 4,
  lease_expires_at: null, recovery_transition_id: null,
  created_at: "2026-12-22T15:00:00.000Z",
  updated_at: "2026-12-22T16:00:00.000Z"
};
const principal = Object.freeze({ authenticated: true, type: "owner", id: "owner" });

function makeDb({ missingTask = false, batchChanges = [1, 1], taskOverrides = {}, lease = null, approvals = [], commits = [] } = {}) {
  const currentTask = { ...task, ...taskOverrides };
  const calls = [];
  const db = {
    calls,
    prepare(sql) {
      calls.push({ type: "prepare", sql });
      return {
        bind(...values) {
          calls.push({ type: "bind", sql, values });
          return {
            async first() {
              if (sql.includes("FROM agent_tasks WHERE id = ?")) {
                return missingTask ? null : { id: currentTask.id, status: currentTask.status,
                  recovery_state: currentTask.recovery_state, lease_generation: currentTask.lease_generation,
                  updated_at: currentTask.updated_at };
              }
              if (sql.includes("FROM agent_tasks WHERE id=?")) return missingTask ? null : task;
              if (sql.includes("FROM agent_task_reconciliation_leases")) return lease;
              return null;
            },
            async all() {
              if (sql.includes("FROM owner_reconciliation_approvals")) return { results: approvals };
              if (sql.includes("FROM owner_reconciliation_resolution_commits")) return { results: commits };
              if (sql.includes("FROM agent_tasks")) return { results: missingTask ? [] : [currentTask] };
              return { results: [] };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ type: "batch", statements: statements.length });
      return batchChanges.map(changes => ({ meta: { changes } }));
    }
  };
  return db;
}

test("issues only after fresh trusted inspection and returns a limited receipt", async () => {
  const db = makeDb();
  const result = await issueFreshOwnerManualResumeAuthorization({
    db, principal, taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.issued, true);
  assert.equal(result.authorization.taskId, 73);
  assert.equal(result.authorization.scope, "manual_resume");
  assert.equal(Date.parse(result.authorization.expiresAt) - Date.parse(result.authorization.issuedAt), 900000);
  assert.equal(result.auditRecorded, true);
  assert.equal(result.executionInvoked, false);
  assert.equal(result.authorizationConsumed, false);
  assert.equal(result.taskResumed, false);
  assert.equal(db.calls.filter(call => call.type === "batch").length, 1);
});

test("rejects unverified principals before touching storage", async () => {
  const db = makeDb();
  const result = await issueFreshOwnerManualResumeAuthorization({
    db, principal: { authenticated: true, type: "owner", id: "attacker" },
    taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.issued, false);
  assert.equal(result.reason, "verified_owner_required");
  assert.equal(db.calls.length, 0);
});

test("rejects missing tasks without issuing or writing", async () => {
  const db = makeDb({ missingTask: true });
  const result = await issueFreshOwnerManualResumeAuthorization({
    db, principal, taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.issued, false);
  assert.equal(result.reason, "task_not_found");
  assert.equal(db.calls.some(call => call.type === "batch"), false);
});

test("fails closed when persistence does not atomically record both rows", async () => {
  const db = makeDb({ batchChanges: [1, 0] });
  const result = await issueFreshOwnerManualResumeAuthorization({
    db, principal, taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(result.issued, false);
  assert.equal(result.reason, "authorization_persistence_failed");
  assert.equal(result.executionInvoked, false);
});


function persistedInspectionDigest(db) {
  const insert = db.calls.find(call =>
    call.type === "bind" &&
    call.sql.includes("INSERT INTO owner_manual_resume_authorizations")
  );
  assert.ok(insert, "authorization insert must be prepared");
  return insert.values[2];
}

test("inspection digest is stable when only observation time and derived expiry flags change", async () => {
  const lease = {
    actor_id: "owner",
    generation: 4,
    expires_at: "2026-12-22T16:00:45.000Z",
    updated_at: "2026-12-22T16:00:00.000Z"
  };
  const approvals = [{
    approval_id: "approval-0000000001",
    resolution: "resume",
    expires_at: "2026-12-22T16:00:45.000Z",
    consumed_at: null,
    revoked_at: null
  }];
  const firstDb = makeDb({ lease, approvals });
  const secondDb = makeDb({ lease, approvals });
  const first = await issueFreshOwnerManualResumeAuthorization({
    db: firstDb, principal, taskId: 73, now: new Date("2026-12-22T16:00:30.000Z"),
    cryptoProvider: webcrypto
  });
  const second = await issueFreshOwnerManualResumeAuthorization({
    db: secondDb, principal, taskId: 73, now: new Date("2026-12-22T16:01:00.000Z"),
    cryptoProvider: webcrypto
  });
  assert.equal(first.issued, true);
  assert.equal(second.issued, true);
  assert.notEqual(first.inspection.observedAt, second.inspection.observedAt);
  assert.equal(persistedInspectionDigest(firstDb), persistedInspectionDigest(secondDb));
});

test("inspection digest changes when the trusted task snapshot changes", async () => {
  const firstDb = makeDb();
  const secondDb = makeDb({
    taskOverrides: { updated_at: "2026-12-22T16:00:01.000Z" }
  });
  const first = await issueFreshOwnerManualResumeAuthorization({
    db: firstDb, principal, taskId: 73, now, cryptoProvider: webcrypto
  });
  const second = await issueFreshOwnerManualResumeAuthorization({
    db: secondDb, principal, taskId: 73, now, cryptoProvider: webcrypto
  });
  assert.equal(first.issued, true);
  assert.equal(second.issued, true);
  assert.notEqual(persistedInspectionDigest(firstDb), persistedInspectionDigest(secondDb));
});
