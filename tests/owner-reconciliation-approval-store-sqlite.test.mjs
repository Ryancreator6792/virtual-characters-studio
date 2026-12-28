import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

import { consumeOwnerReconciliationApproval as consume } from "../src/agents/owner-reconciliation-approval-store.js";

const migration = await readFile(new URL("../migrations/0014_owner_reconciliation_approval_consumption.sql", import.meta.url), "utf8");
const expiryInvariantMigration = await readFile(new URL("../migrations/0018_owner_reconciliation_approval_expiry_invariant.sql", import.meta.url), "utf8");
const now = "2026-12-22T13:00:00.000Z";
const grant = {
  approval_id: "approval-atomic-1", owner_id: "owner", task_id: 42, effect_id: 7,
  resolution: "applied", operation_key: "op-42", request_fingerprint: "f".repeat(64),
  evidence_digest: "e".repeat(64), expires_at: "2026-12-22T13:05:00.000Z",
  consumed_at: null, revoked_at: null, created_at: now
};

function createAdapter(sqlite) {
  return {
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
}

function seed(sqlite, approval = grant, { installExpiryInvariant = true } = {}) {
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY)");
  sqlite.exec("INSERT INTO agent_tasks (id) VALUES (42)");
  sqlite.exec(migration);
  if (installExpiryInvariant) sqlite.exec(expiryInvariantMigration);
  sqlite.prepare(`
    INSERT INTO owner_reconciliation_approvals
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, expires_at, consumed_at, revoked_at, created_at)
    VALUES (@approval_id, @owner_id, @task_id, @effect_id, @resolution, @operation_key,
       @request_fingerprint, @evidence_digest, @expires_at, @consumed_at, @revoked_at, @created_at)
  `).run(approval);
}

const args = overrides => ({
  approvalId: grant.approval_id, ownerId: "owner", taskId: 42, effectId: 7,
  resolution: "applied", operationKey: "op-42", requestFingerprint: "f".repeat(64),
  evidenceDigest: "e".repeat(64), now, ...overrides
});

test("migration creates constrained approval storage and append-only audit receipts", () => {
  const db = new DatabaseSync(":memory:");
  try {
    seed(db);
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='owner_reconciliation_approvals'").get());
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='owner_reconciliation_approval_audit'").get());
    db.prepare(`INSERT INTO owner_reconciliation_approval_audit
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, consumed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        grant.approval_id, "owner", 42, 7, "applied", "op-42", "f".repeat(64), "e".repeat(64), now
      );
    assert.throws(() => db.prepare("UPDATE owner_reconciliation_approval_audit SET owner_id='tampered'").run(), /append-only/);
    assert.throws(() => db.prepare("DELETE FROM owner_reconciliation_approval_audit").run(), /append-only/);
    assert.throws(() => db.prepare("UPDATE owner_reconciliation_approvals SET evidence_digest = ? WHERE approval_id = ?").run("a".repeat(64), grant.approval_id), /identity is immutable/);
    assert.throws(() => db.prepare("UPDATE owner_reconciliation_approvals SET consumed_at = ?, revoked_at = ? WHERE approval_id = ?").run(now, now, grant.approval_id), /CHECK constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO owner_reconciliation_approvals VALUES ('bad','intruder',42,7,'applied','op','f','e','x',NULL,NULL,'x')").run(), /canonical UTC timestamp/);
    for (const [index, expiresAt] of [
      "2026-12-22T13:05:00Z",
      "2026-12-22T13:05:00.000+00:00",
      "2026-12-22T15:05:00.000+02:00",
      "2026-02-30T13:05:00.000Z",
      "2026-12-22T13:05:00.123456Z",
      "not-a-timestamp"
    ].entries()) {
      assert.throws(() => db.prepare(`
        INSERT INTO owner_reconciliation_approvals
          (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
           request_fingerprint, evidence_digest, expires_at, consumed_at, revoked_at, created_at)
        VALUES (@approval_id, @owner_id, @task_id, @effect_id, @resolution, @operation_key,
           @request_fingerprint, @evidence_digest, @expires_at, @consumed_at, @revoked_at, @created_at)
      `).run({ ...grant, approval_id: "invalid-expiry-" + index, expires_at: expiresAt }),
      /canonical UTC timestamp/);
    }
  } finally { db.close(); }
});

test("consumption is single-use under concurrent attempts and writes one receipt", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    seed(db);
    const adapter = createAdapter(db);
    const results = await Promise.all([consume({ db: adapter, ...args() }), consume({ db: adapter, ...args() })]);
    assert.equal(results.filter(result => result.consumed).length, 1);
    assert.equal(results.filter(result => !result.consumed).length, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 1);
    assert.equal(db.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(grant.approval_id).consumed_at, now);
  } finally { db.close(); }
});

test("mismatched tuples, expired, revoked, and previously consumed approvals fail closed", async () => {
  for (const [patch, reason] of [
    [{ taskId: 99 }, "approval_not_current_or_tuple_mismatch"],
    [{ effectId: 99 }, "approval_not_current_or_tuple_mismatch"],
    [{ resolution: "not_applied" }, "approval_not_current_or_tuple_mismatch"],
    [{ operationKey: "other" }, "approval_not_current_or_tuple_mismatch"],
    [{ requestFingerprint: "a".repeat(64) }, "approval_not_current_or_tuple_mismatch"],
    [{ evidenceDigest: "b".repeat(64) }, "approval_not_current_or_tuple_mismatch"]
  ]) {
    const db = new DatabaseSync(":memory:");
    try { seed(db); const result = await consume({ db: createAdapter(db), ...args(patch) }); assert.deepEqual(result, { consumed: false, reason }); }
    finally { db.close(); }
  }
  for (const update of [
    "UPDATE owner_reconciliation_approvals SET revoked_at = '2026-12-22T12:59:00.000Z'",
    "UPDATE owner_reconciliation_approvals SET consumed_at = '2026-12-22T12:59:00.000Z'"
  ]) {
    const db = new DatabaseSync(":memory:");
    try { seed(db); db.exec(update); const result = await consume({ db: createAdapter(db), ...args() }); assert.equal(result.consumed, false); }
    finally { db.close(); }
  }
  const expiredDb = new DatabaseSync(":memory:");
  try {
    seed(expiredDb, { ...grant, expires_at: "2026-12-22T13:00:00.000Z" });
    const expired = await consume({ db: createAdapter(expiredDb), ...args() });
    assert.equal(expired.consumed, false);
  } finally { expiredDb.close(); }
});

test("legacy malformed expiry values cannot be consumed by the isolated approval store", async () => {
  const malformedExpiries = [
    "2026-12-22T13:05:00Z",
    "2026-12-22T13:05:00.000+00:00",
    "2026-12-22T15:05:00.000+02:00",
    "2026-02-30T13:05:00.000Z",
    "2026-12-22T13:05:00.123456Z",
    "not-a-timestamp"
  ];

  for (const [index, expiresAt] of malformedExpiries.entries()) {
    const db = new DatabaseSync(":memory:");
    const approvalId = "legacy-expiry-" + index;
    try {
      // Model a pre-invariant database containing a legacy row. The atomic
      // consume statement must reject it even when migration 0018 triggers
      // are absent.
      seed(db, { ...grant, approval_id: approvalId, expires_at: expiresAt },
        { installExpiryInvariant: false });
      const result = await consume({ db: createAdapter(db), ...args({ approvalId }) });
      assert.deepEqual(result, {
        consumed: false,
        reason: "approval_not_current_or_tuple_mismatch"
      });
      assert.equal(db.prepare(
        "SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?"
      ).get(approvalId).consumed_at, null);
      assert.equal(db.prepare(
        "SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit WHERE approval_id=?"
      ).get(approvalId).count, 0);
    } finally {
      db.close();
    }
  }
});

test("audit insertion failure rolls back consumption", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    seed(db);
    db.exec("CREATE TRIGGER reject_approval_audit BEFORE INSERT ON owner_reconciliation_approval_audit BEGIN SELECT RAISE(ABORT, 'synthetic approval audit failure'); END");
    await assert.rejects(() => consume({ db: createAdapter(db), ...args() }), /synthetic approval audit failure/);
    assert.equal(db.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(grant.approval_id).consumed_at, null);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 0);
  } finally { db.close(); }
});

test("consumption survives a process restart and a replay remains rejected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vcs-owner-approval-"));
  const path = join(dir, "approval.sqlite");
  try {
    let db = new DatabaseSync(path);
    seed(db);
    const first = await consume({ db: createAdapter(db), ...args() });
    assert.equal(first.consumed, true);
    db.close();

    db = new DatabaseSync(path);
    try {
      const replay = await consume({ db: createAdapter(db), ...args() });
      assert.equal(replay.consumed, false);
      assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_reconciliation_approval_audit").get().count, 1);
    } finally { db.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects malformed caller tuple before issuing storage statements", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    seed(db);
    await assert.rejects(() => consume({ db: createAdapter(db), ...args({ ownerId: "attacker" }) }), /verified owner identifier/);
    await assert.rejects(() => consume({ db: createAdapter(db), ...args({ requestFingerprint: "not-a-digest" }) }), /SHA-256/);
    assert.equal(db.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(grant.approval_id).consumed_at, null);
  } finally { db.close(); }
});
