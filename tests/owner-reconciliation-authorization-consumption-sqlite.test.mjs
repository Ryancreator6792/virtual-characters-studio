import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

import { authorizeAndConsumeOwnerReconciliationApproval as authorizeAndConsume } from "../src/agents/owner-reconciliation-authorization-consumption.js";

const migration = await readFile(new URL("../migrations/0014_owner_reconciliation_approval_consumption.sql", import.meta.url), "utf8");
const now = "2026-12-22T13:00:00.000Z";
const principal = Object.freeze({ authenticated: true, type: "owner", id: "owner" });
const task = { id: 42, status: "failed", recoveryState: "awaiting_reconciliation" };
const effect = { id: 7, taskId: 42, state: "unknown", operationKey: "op-42", requestFingerprint: "f".repeat(64) };
const action = { taskId: 42, effectId: 7, resolution: "applied", operationKey: "op-42",
  requestFingerprint: "f".repeat(64), evidenceDigest: "e".repeat(64) };
const approval = { approvalId: "approval-integration-1", ownerId: "owner", taskId: 42, effectId: 7,
  resolution: "applied", operationKey: "op-42", requestFingerprint: "f".repeat(64),
  evidenceDigest: "e".repeat(64), expiresAt: "2026-12-22T13:05:00.000Z",
  consumedAt: null, revokedAt: null };

function fixture({ expiresAt = approval.expiresAt, revokedAt = null, consumedAt = null } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY)");
  sqlite.exec("INSERT INTO agent_tasks (id) VALUES (42)");
  sqlite.exec(migration);
  sqlite.prepare(`
    INSERT INTO owner_reconciliation_approvals
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, expires_at, consumed_at, revoked_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(approval.approvalId, approval.ownerId, approval.taskId, approval.effectId,
    approval.resolution, approval.operationKey, approval.requestFingerprint,
    approval.evidenceDigest, expiresAt, consumedAt, revokedAt, now);

  const db = {
    prepare(sql) {
      return { bind(...values) { return { run() {
        const result = sqlite.prepare(sql).run(...values);
        return { meta: { changes: Number(result.changes) } };
      } }; } };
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

const input = overrides => ({ principal, task, effect, approval, action, now, ...overrides });

test("verified owner policy and atomic storage compose into one successful authorization boundary", async () => {
  const { sqlite, db } = fixture();
  try {
    const result = await authorizeAndConsume({ db, ...input() });
    assert.equal(result.authorized, true);
    assert.equal(result.consumed, true);
    assert.equal(result.reason, "owner_approval_consumed");
    assert.equal(result.approvalId, approval.approvalId);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 1);
    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, now);
  } finally { sqlite.close(); }
});

test("policy denials do not invoke the storage batch or consume any approval", async () => {
  const { sqlite, db } = fixture();
  let batches = 0;
  const observedDb = { ...db, async batch(statements) { batches += 1; return db.batch(statements); } };
  try {
    const result = await authorizeAndConsume({ db: observedDb, ...input({
      principal: { authenticated: true, type: "agent", id: "owner" }
    }) });
    assert.deepEqual(result, { authorized: false, consumed: false, reason: "verified_owner_required" });
    assert.equal(batches, 0);
    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 0);
  } finally { sqlite.close(); }
});

test("policy approval cannot override a changed or revoked durable record", async () => {
  for (const options of [
    { expiresAt: now },
    { revokedAt: "2026-12-22T12:59:00.000Z" },
    { consumedAt: "2026-12-22T12:59:00.000Z" }
  ]) {
    const { sqlite, db } = fixture(options);
    try {
      const result = await authorizeAndConsume({ db, ...input() });
      assert.equal(result.authorized, false);
      assert.equal(result.consumed, false);
      assert.equal(result.reason, "approval_not_current_or_tuple_mismatch");
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 0);
    } finally { sqlite.close(); }
  }
});

test("legacy malformed durable expiry values fail closed after a valid policy snapshot", async () => {
  const malformedExpiries = [
    "2026-12-22T13:05:00Z",
    "2026-12-22T13:05:00.000+00:00",
    "2026-12-22T15:05:00.000+02:00",
    "2026-02-30T13:05:00.000Z",
    "2026-12-22T13:05:00.123456Z",
    "not-a-timestamp"
  ];

  for (const expiresAt of malformedExpiries) {
    // The policy snapshot stays canonical and valid; only the durable row is
    // malformed. This proves SQL independently rejects legacy storage.
    const { sqlite, db } = fixture({ expiresAt });
    try {
      const result = await authorizeAndConsume({ db, ...input() });
      assert.equal(result.authorized, false);
      assert.equal(result.consumed, false);
      assert.equal(result.reason, "approval_not_current_or_tuple_mismatch");
      assert.equal(sqlite.prepare(
        "SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?"
      ).get(approval.approvalId).consumed_at, null);
      assert.equal(sqlite.prepare(
        "SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit"
      ).get().count, 0);
    } finally {
      sqlite.close();
    }
  }
});

test("simultaneous policy passes yield exactly one consumed approval and one audit receipt", async () => {
  const { sqlite, db } = fixture();
  try {
    const results = await Promise.all([
      authorizeAndConsume({ db, ...input() }),
      authorizeAndConsume({ db, ...input() })
    ]);
    assert.equal(results.filter(result => result.authorized && result.consumed).length, 1);
    assert.equal(results.filter(result => !result.authorized && !result.consumed).length, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 1);
  } finally { sqlite.close(); }
});

test("approval from another task, effect, or evidence cannot cross the boundary", async () => {
  const { sqlite, db } = fixture();
  try {
    for (const patch of [
      { task: { ...task, id: 43 } },
      { effect: { ...effect, id: 8 } },
      { action: { ...action, evidenceDigest: "a".repeat(64) } },
      { approval: { ...approval, resolution: "not_applied" } }
    ]) {
      const result = await authorizeAndConsume({ db, ...input(patch) });
      assert.equal(result.authorized, false);
      assert.equal(result.consumed, false);
    }
    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 0);
  } finally { sqlite.close(); }
});
