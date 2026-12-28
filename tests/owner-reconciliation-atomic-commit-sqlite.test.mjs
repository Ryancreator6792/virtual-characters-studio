import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { commitOwnerReconciliationResolution as commit } from "../src/agents/owner-reconciliation-atomic-commit.js";

const now = "2026-12-22T14:00:00.000Z";
const token = "a".repeat(64), fingerprint = "f".repeat(64), evidence = "e".repeat(64);
const principal = Object.freeze({ authenticated: true, type: "owner", id: "owner" });
const task = { id: 42, status: "failed", recoveryState: "awaiting_reconciliation" };
const effect = { id: 1, taskId: 42, state: "unknown", operationKey: "op-42", requestFingerprint: fingerprint };
const action = { taskId: 42, effectId: 1, resolution: "applied", operationKey: "op-42",
  requestFingerprint: fingerprint, evidenceDigest: evidence };
const approval = { approvalId: "approval-commit-1", ownerId: "owner", taskId: 42, effectId: 1,
  resolution: "applied", operationKey: "op-42", requestFingerprint: fingerprint,
  evidenceDigest: evidence, expiresAt: "2026-12-22T14:05:00.000Z", consumedAt: null, revokedAt: null };
const eventIdFactory = () => "b".repeat(32);

function createFixture({ durable = false, resolution = 'applied' } = {}) {
  // Use an on-disk SQLite file for every fixture so setup and reopened
  // connections always observe the same schema and rows. durable documents
  // the explicit process-restart scenario exercised by its caller.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-owner-commit-"));
  const databasePath = path.join(directory, "commit.sqlite");
  function open() {
    const sqlite = new DatabaseSync(databasePath);
    sqlite.exec("PRAGMA foreign_keys = ON");
    const db = {
      prepare(sql) { return { bind(...values) {
        return {
          first() { return sqlite.prepare(sql).get(...values) ?? null; },
          run() { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(r.changes) } }; }
        };
      } }; },
      async batch(items) {
        sqlite.exec("BEGIN IMMEDIATE");
        try { const results = items.map(item => item.run()); sqlite.exec("COMMIT"); return results; }
        catch (error) { sqlite.exec("ROLLBACK"); throw error; }
      }
    };
    return { sqlite, db };
  }
  const connection = open();
  connection.sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY, status TEXT NOT NULL, recovery_state TEXT NOT NULL
    );
    INSERT INTO agent_tasks VALUES (42, 'failed', 'awaiting_reconciliation');
  `);
  for (const name of [
    "0008_durable_agent_task_effect_journal.sql",
    "0011_durable_reconciliation_lease.sql",
    "0012_reconciliation_lease_lifecycle_audit.sql",
    "0013_reconciliation_effect_resolution_audit.sql",
    "0014_owner_reconciliation_approval_consumption.sql",
    "0015_owner_reconciliation_atomic_commit.sql"
  ]) {
    if (name === "0015_owner_reconciliation_atomic_commit.sql") continue;
    connection.sqlite.exec(fs.readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
  }
  connection.sqlite.prepare(`
    INSERT INTO agent_task_effects
      (task_id, operation_key, operation_type, request_fingerprint, attempt_generation,
       last_lease_generation, state, created_at, updated_at)
    VALUES (42, 'op-42', 'image.generate', ?, 1, 1, 'unknown', ?, ?)
  `).run(fingerprint, now, now);
  connection.sqlite.prepare(`
    INSERT INTO agent_task_reconciliation_leases
      (task_id, actor_id, lease_token, generation, expires_at, created_at, updated_at)
    VALUES (42, 'owner', ?, 4, '2026-12-22T14:05:00.000Z', ?, ?)
  `).run(token, now, now);
  connection.sqlite.prepare(`
    INSERT INTO owner_reconciliation_approvals
      (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
       request_fingerprint, evidence_digest, expires_at, created_at)
    VALUES (?, 'owner', 42, 1, ?, 'op-42', ?, ?, '2026-12-22T14:05:00.000Z', ?)
  `).run(approval.approvalId, resolution, fingerprint, evidence, now);
  connection.sqlite.exec(fs.readFileSync(new URL("../migrations/0015_owner_reconciliation_atomic_commit.sql", import.meta.url), "utf8"));
  connection.sqlite.close();
  return {
    open,
    cleanup() { fs.rmSync(directory, { recursive: true, force: true }); }
  };
}
const args = overrides => ({
  principal, task, effect, approval, action, leaseToken: token, leaseGeneration: 4,
  now, eventIdFactory, ...overrides
});

function assertCommittedState(sqlite) {
  assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, now);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_approval_audit").get().n, 1);
  assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "reconciled_applied");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 1);
  assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, null);
}

test("one atomic batch consumes approval, resolves effect, writes linked receipts, and releases lease", async () => {
  const fixture = createFixture(), { sqlite, db } = fixture.open();
  try {
    const result = await commit({ db, ...args() });
    assert.equal(result.committed, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state, "reconciled_applied");
    assert.equal(result.taskResumed, false);
    assert.equal(result.retryScheduled, false);
    assert.equal(result.providerInvoked, false);
    assertCommittedState(sqlite);
    const linked = sqlite.prepare(`
      SELECT resolution_commit.approval_id, resolution_commit.reconciliation_event_id, audit.event_type
      FROM owner_reconciliation_resolution_commits resolution_commit
      JOIN agent_task_reconciliation_audit audit ON audit.event_id=resolution_commit.reconciliation_event_id
    `).get();
    assert.equal(linked.approval_id, approval.approvalId);
    assert.equal(linked.event_type, "effect_resolved");
  } finally { sqlite.close(); fixture.cleanup(); }
});

test("unauthorized principal and mismatched evidence do not consume approval or mutate effect", async () => {
  const fixture = createFixture(), { sqlite, db } = fixture.open();
  try {
    const denied = await commit({ db, ...args({ principal: { authenticated: true, type: "agent", id: "owner" } }) });
    assert.equal(denied.committed, false);
    assert.equal(denied.reason, "verified_owner_required");
    const mismatch = await commit({ db, ...args({ action: { ...action, evidenceDigest: "c".repeat(64) } }) });
    assert.equal(mismatch.committed, false);
    assert.equal(mismatch.reason, "approval_tuple_mismatch");
    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals").get().consumed_at, null);
    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects").get().state, "unknown");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 0);
  } finally { sqlite.close(); fixture.cleanup(); }
});

test("missing or expired exact lease leaves approval and effect untouched", async () => {
  for (const change of [
    "UPDATE agent_task_reconciliation_leases SET lease_token=NULL, actor_id=NULL, expires_at=NULL WHERE task_id=42",
    "UPDATE agent_task_reconciliation_leases SET expires_at='2026-12-22T14:00:00.000Z' WHERE task_id=42"
  ]) {
    const fixture = createFixture(), { sqlite, db } = fixture.open();
    try {
      sqlite.exec(change);
      const result = await commit({ db, ...args() });
      assert.equal(result.committed, false);
      assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals").get().consumed_at, null);
      assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects").get().state, "unknown");
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 0);
    } finally { sqlite.close(); fixture.cleanup(); }
  }
});

test("failure in either audit domain or lease release rolls back every earlier write", async () => {
  for (const trigger of [
    "CREATE TRIGGER fail_approval_audit BEFORE INSERT ON owner_reconciliation_approval_audit BEGIN SELECT RAISE(ABORT, 'approval audit failure'); END",
    "CREATE TRIGGER fail_resolution_audit BEFORE INSERT ON agent_task_reconciliation_audit WHEN NEW.event_type='effect_resolved' BEGIN SELECT RAISE(ABORT, 'resolution audit failure'); END",
    "CREATE TRIGGER fail_commit_receipt BEFORE INSERT ON owner_reconciliation_resolution_commits BEGIN SELECT RAISE(ABORT, 'commit receipt failure'); END",
    "CREATE TRIGGER fail_lease_release BEFORE UPDATE OF lease_token ON agent_task_reconciliation_leases WHEN OLD.lease_token IS NOT NULL BEGIN SELECT RAISE(ABORT, 'lease release failure'); END"
  ]) {
    const fixture = createFixture(), { sqlite, db } = fixture.open();
    try {
      sqlite.exec(trigger);
      await assert.rejects(() => commit({ db, ...args() }), /failure/);
      assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals").get().consumed_at, null);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_approval_audit").get().n, 0);
      assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects").get().state, "unknown");
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 0);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 0);
      assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases").get().lease_token, token);
    } finally { sqlite.close(); fixture.cleanup(); }
  }
});

test("lost response after commit is recovered from the linked receipt after process restart", async () => {
  const fixture = createFixture({ durable: true });
  let connection = fixture.open();
  try {
    const first = await commit({ db: connection.db, ...args() });
    assert.equal(first.committed, true);
    connection.sqlite.close();

    connection = fixture.open();
    const replay = await commit({ db: connection.db, ...args() });
    assert.equal(replay.committed, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.reconciliationEventId, eventIdFactory());
    assertCommittedState(connection.sqlite);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});

test("concurrent duplicate commits produce one durable commit receipt", async () => {
  const fixture = createFixture(), { sqlite, db } = fixture.open();
  try {
    let sequence = 0;
    const distinctEventId = () => (++sequence === 1 ? "b" : "c").repeat(32);
    const results = await Promise.all([
      commit({ db, ...args({ eventIdFactory: distinctEventId }) }),
      commit({ db, ...args({ eventIdFactory: distinctEventId }) })
    ]);
    assert.equal(results.filter(result => result.committed).length, 2);
    assert.equal(results.filter(result => result.replayed).length, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 1);
  } finally { sqlite.close(); fixture.cleanup(); }
});

test("not-applied outcome remains quarantined and never resumes task or retries", async () => {
  const fixture = createFixture({ resolution: "not_applied" }), { sqlite, db } = fixture.open();
  try {
    const result = await commit({ db, ...args({
      action: { ...action, resolution: "not_applied" },
      approval: { ...approval, resolution: "not_applied" }
    }) });
    assert.equal(result.committed, true);
    assert.equal(result.state, "reconciled_not_applied");
    assert.deepEqual({ ...sqlite.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id=42").get() },
      { status: "failed", recovery_state: "awaiting_reconciliation" });
  } finally { sqlite.close(); fixture.cleanup(); }
});


test("atomic owner commit rolls back when the reconciliation audit event ID collides", async () => {
  const fixture = createFixture(), { sqlite, db } = fixture.open();
  try {
    sqlite.prepare(`
      INSERT INTO agent_task_reconciliation_audit
        (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
      VALUES (?, 42, 'owner', 'lease_claimed', 4, '2026-12-22T14:05:00.000Z', ?)
    `).run(eventIdFactory(), now);

    await assert.rejects(() => commit({ db, ...args() }), /UNIQUE constraint failed/);

    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_approval_audit").get().n, 0);
    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "unknown");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 0);
    assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, token);
  } finally { sqlite.close(); fixture.cleanup(); }
});


test("atomic owner commit rolls back when the approval consumption event ID collides", async () => {
  const fixture = createFixture(), { sqlite, db } = fixture.open();
  try {
    sqlite.prepare(`
      INSERT INTO owner_reconciliation_approvals
        (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
         request_fingerprint, evidence_digest, expires_at, consumed_at,
         created_at, consumption_event_id)
      VALUES ('prior-consumed-approval', 'owner', 42, 1, 'applied', 'op-42',
        ?, ?, '2026-12-22T14:05:00.000Z', ?, ?, ?)
    `).run(fingerprint, evidence, now, now, eventIdFactory());

    await assert.rejects(() => commit({ db, ...args() }), /UNIQUE constraint failed/);

    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, null);
    assert.equal(sqlite.prepare("SELECT consumption_event_id FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumption_event_id, null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_approval_audit").get().n, 0);
    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "unknown");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 0);
    assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, token);
  } finally { sqlite.close(); fixture.cleanup(); }
});


test("atomic owner commit rolls back when the durable task-effect receipt already exists", async () => {
  const fixture = createFixture(), { sqlite, db } = fixture.open();
  const priorEventId = "c".repeat(32);
  try {
    sqlite.prepare(`
      INSERT INTO owner_reconciliation_approvals
        (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
         request_fingerprint, evidence_digest, expires_at, consumed_at,
         revoked_at, created_at, consumption_event_id)
      VALUES ('prior-committed-approval', 'owner', 42, 1, 'applied', 'op-42',
        ?, ?, '2026-12-22T14:05:00.000Z', ?, NULL, ?, ?)
    `).run(fingerprint, evidence, now, now, priorEventId);
    sqlite.prepare(`
      INSERT INTO owner_reconciliation_approval_audit
        (approval_id, owner_id, task_id, effect_id, resolution, operation_key,
         request_fingerprint, evidence_digest, consumed_at, consumption_event_id)
      VALUES ('prior-committed-approval', 'owner', 42, 1, 'applied', 'op-42',
        ?, ?, ?, ?)
    `).run(fingerprint, evidence, now, priorEventId);
    sqlite.prepare(`
      INSERT INTO agent_task_reconciliation_audit
        (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
      VALUES (?, 42, 'owner', 'effect_resolved', 3, '2026-12-22T14:05:00.000Z', ?)
    `).run(priorEventId, now);
    sqlite.prepare(`
      INSERT INTO owner_reconciliation_resolution_commits
        (approval_id, task_id, effect_id, resolution, operation_key,
         request_fingerprint, evidence_digest, reconciliation_event_id,
         lease_generation, committed_at)
      VALUES ('prior-committed-approval', 42, 1, 'applied', 'op-42',
        ?, ?, ?, 3, ?)
    `).run(fingerprint, evidence, priorEventId, now);

    await assert.rejects(() => commit({ db, ...args() }), /NOT NULL constraint failed: agent_task_reconciliation_audit\.event_id/);

    assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumed_at, null);
    assert.equal(sqlite.prepare("SELECT consumption_event_id FROM owner_reconciliation_approvals WHERE approval_id=?").get(approval.approvalId).consumption_event_id, null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_approval_audit").get().n, 1);
    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "unknown");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 1);
    assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, token);
  } finally { sqlite.close(); fixture.cleanup(); }
});


test("committed receipt replay requires the exact original evidence tuple", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    const first = await commit({ db: connection.db, ...args() });
    assert.equal(first.committed, true);
    assert.equal(first.replayed, false);
    connection.sqlite.close();

    connection = fixture.open();
    let batchCalls = 0;
    const guardedDb = {
      prepare: (...values) => connection.db.prepare(...values),
      async batch() {
        batchCalls += 1;
        throw new Error("a mismatched replay must not attempt a commit batch");
      }
    };
    const mismatch = await commit({
      db: guardedDb,
      ...args({ action: { ...action, evidenceDigest: "d".repeat(64) } })
    });

    assert.equal(mismatch.committed, false);
    assert.equal(mismatch.replayed, false);
    assert.equal(mismatch.reason, "approval_tuple_mismatch");
    assert.equal(batchCalls, 0);

    for (const invalidAction of [
      { ...action, taskId: task.id + 1 },
      { ...action, effectId: effect.id + 1 },
      { ...action, operationKey: "different-operation" },
      { ...action, requestFingerprint: "a".repeat(64) }
    ]) {
      const rejected = await commit({
        db: guardedDb,
        ...args({ action: invalidAction })
      });
      assert.equal(rejected.committed, false);
      assert.equal(rejected.replayed, false);
      assert.equal(rejected.reason, "action_tuple_mismatch");
    }
    assert.equal(batchCalls, 0);
    assertCommittedState(connection.sqlite);

    const exactReplay = await commit({ db: connection.db, ...args() });
    assert.equal(exactReplay.committed, true);
    assert.equal(exactReplay.replayed, true);
    assert.equal(exactReplay.reconciliationEventId, first.reconciliationEventId);
    assertCommittedState(connection.sqlite);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("atomic commit rejects malformed legacy approval expiry values at the storage boundary", async () => {
  // This fixture intentionally uses the pre-0018 schema so it can represent
  // rows that were already present before the canonical-expiry triggers.
  const malformedExpiries = [
    "2026-12-22T14:05:00+00:00",
    "2026-02-30T14:05:00.000Z",
    "2026-12-22T14:05:00Z",
    "2026-12-22T14:05:00.0000Z",
    "not-a-date"
  ];
  for (const expiresAt of malformedExpiries) {
    const fixture = createFixture(), { sqlite, db } = fixture.open();
    try {
      sqlite.prepare("UPDATE owner_reconciliation_approvals SET expires_at=? WHERE approval_id=?")
        .run(expiresAt, approval.approvalId);

      const result = await commit({ db, ...args() });
      assert.equal(result.committed, false, expiresAt);
      assert.equal(result.replayed, false, expiresAt);
      assert.equal(result.reason, "approval_or_lease_not_current", expiresAt);
      assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_reconciliation_approvals").get().consumed_at, null);
      assert.equal(sqlite.prepare("SELECT consumption_event_id FROM owner_reconciliation_approvals").get().consumption_event_id, null);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_approval_audit").get().n, 0);
      assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "unknown");
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 0);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM owner_reconciliation_resolution_commits").get().n, 0);
      assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, token);
    } finally { sqlite.close(); fixture.cleanup(); }
  }
});
