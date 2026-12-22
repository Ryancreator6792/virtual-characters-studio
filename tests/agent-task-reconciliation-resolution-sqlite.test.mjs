import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { resolveAgentTaskEffectWithReconciliationLease } from "../src/agents/agent-task-reconciliation-resolution.js";

const now = "2026-12-22T12:00:01.000Z";
const token = "a".repeat(64), fingerprint = "f".repeat(64), eventId = "1".repeat(32);

function adapter(sqlite) {
  return {
    prepare(sql) { return { bind(...values) { return {
      first() { return sqlite.prepare(sql).get(...values) ?? null; },
      run() { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(r.changes) } }; }
    }; } }; },
    async batch(items) {
      sqlite.exec("BEGIN IMMEDIATE");
      try { const out = items.map(x => x.run()); sqlite.exec("COMMIT"); return out; }
      catch (e) { sqlite.exec("ROLLBACK"); throw e; }
    }
  };
}
async function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(`CREATE TABLE agent_tasks (
    id INTEGER PRIMARY KEY, status TEXT NOT NULL, recovery_state TEXT NOT NULL
  )`);
  sqlite.exec(await readFile(new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url), "utf8"));
  sqlite.exec(await readFile(new URL("../migrations/0011_durable_reconciliation_lease.sql", import.meta.url), "utf8"));
  sqlite.exec(await readFile(new URL("../migrations/0012_reconciliation_lease_lifecycle_audit.sql", import.meta.url), "utf8"));
  sqlite.exec(await readFile(new URL("../migrations/0013_reconciliation_effect_resolution_audit.sql", import.meta.url), "utf8"));
  sqlite.prepare("INSERT INTO agent_tasks VALUES (42, 'failed', 'awaiting_reconciliation')").run();
  sqlite.prepare(`INSERT INTO agent_task_effects
    (task_id, operation_key, operation_type, request_fingerprint, attempt_generation,
     last_lease_generation, state, created_at, updated_at)
    VALUES (42, 'op-42', 'image.generate', ?, 1, 1, 'unknown', ?, ?)`).run(fingerprint, now, now);
  sqlite.prepare(`INSERT INTO agent_task_reconciliation_leases
    (task_id, actor_id, lease_token, generation, expires_at, created_at, updated_at)
    VALUES (42, 'owner', ?, 3, '2026-12-22T12:05:00.000Z', ?, ?)`).run(token, now, now);
  return { sqlite, db: adapter(sqlite) };
}
const args = overrides => ({ taskId: 42, effectId: 1, actorId: "owner", token,
  generation: 3, operationKey: "op-42", requestFingerprint: fingerprint,
  resolution: "applied", now, eventIdFactory: () => eventId, ...overrides });

test("resolves only an unknown effect under the exact active lease and releases it atomically", async () => {
  const { sqlite, db } = await fixture();
  try {
    const before = { ...sqlite.prepare("SELECT * FROM agent_tasks WHERE id=42").get() };
    const result = await resolveAgentTaskEffectWithReconciliationLease({ db, ...args() });
    assert.equal(result.resolved, true);
    assert.equal(result.state, "reconciled_applied");
    assert.equal(result.taskResumed, false);
    assert.equal(result.retryScheduled, false);
    assert.equal(result.providerInvoked, false);
    assert.deepEqual({ ...sqlite.prepare("SELECT * FROM agent_tasks WHERE id=42").get() }, before);
    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "reconciled_applied");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_effect_events WHERE from_state='unknown' AND to_state='reconciled_applied'").get().n, 1);
    assert.equal(sqlite.prepare("SELECT event_type FROM agent_task_reconciliation_audit WHERE event_id=?").get(eventId).event_type, "effect_resolved");
    assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, null);
  } finally { sqlite.close(); }
});

test("rejects stale actor, token, generation, fingerprint, expired lease, and unsupported resolution without mutation", async () => {
  for (const overrides of [
    { actorId: "other" }, { token: "b".repeat(64) }, { generation: 4 },
    { requestFingerprint: "e".repeat(64) }, { now: "2026-12-22T12:05:00.000Z" },
    { resolution: "retry" }
  ]) {
    const { sqlite, db } = await fixture();
    try {
      if (overrides.resolution === "retry") {
        await assert.rejects(() => resolveAgentTaskEffectWithReconciliationLease({ db, ...args(overrides) }), /resolution/);
      } else {
        const result = await resolveAgentTaskEffectWithReconciliationLease({ db, ...args(overrides) });
        assert.equal(result.resolved, false);
      }
      assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "unknown");
      assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, token);
    } finally { sqlite.close(); }
  }
});

test("audit failure rolls back effect resolution and lease release", async () => {
  const { sqlite, db } = await fixture();
  try {
    sqlite.exec("CREATE TRIGGER reject_resolution_audit BEFORE INSERT ON agent_task_reconciliation_audit WHEN NEW.event_type='effect_resolved' BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END");
    await assert.rejects(() => resolveAgentTaskEffectWithReconciliationLease({ db, ...args() }), /synthetic audit failure/);
    assert.equal(sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "unknown");
    assert.equal(sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, token);
  } finally { sqlite.close(); }
});

test("not-applied resolution is evidence only and task stays quarantined", async () => {
  const { sqlite, db } = await fixture();
  try {
    const result = await resolveAgentTaskEffectWithReconciliationLease({ db,
      ...args({ resolution: "not_applied", eventIdFactory: () => "2".repeat(32) }) });
    assert.equal(result.state, "reconciled_not_applied");
    const task = sqlite.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id=42").get();
    assert.deepEqual({ ...task }, { status: "failed", recovery_state: "awaiting_reconciliation" });
  } finally { sqlite.close(); }
});
