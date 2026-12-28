import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { scanDurableTaskRecoveryCandidates } from "../src/agents/agent-task-recovery-candidate-scanner.js";
import { coordinateDurableTaskRecoveryBatch } from "../src/agents/agent-task-recovery-coordinator.js";
import { recoverExpiredAgentTaskLease } from "../src/agents/agent-task-lease-store.js";
import { runDurableTaskRecoveryPass } from "../src/agents/agent-task-recovery-pass.js";

const now = "2026-12-23T12:00:00.000Z";
const migrations = [
  "0006_durable_agent_task_recovery.sql",
  "0008_durable_agent_task_effect_journal.sql",
  "0009_durable_task_recovery_audit.sql",
  "0010_atomic_recovery_audit_transition.sql"
].map(name => fs.readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));

class Statement {
  constructor(native, sql) { this.native = native; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.native.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.native.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.native.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}
class LocalD1 {
  constructor(native) { this.native = native; }
  prepare(sql) { return new Statement(this.native, sql); }
}

function fixture() {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys = ON;");
  native.exec(`
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, character_id INTEGER,
      content_id INTEGER, agent_role TEXT NOT NULL, task_type TEXT NOT NULL,
      input_data TEXT, output_data TEXT, status TEXT DEFAULT 'queued',
      priority INTEGER DEFAULT 5, attempts INTEGER DEFAULT 0, error_message TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, started_at TEXT, completed_at TEXT
    );
  `);
  for (const migration of migrations) native.exec(migration);
  native.prepare(`
    INSERT INTO agent_tasks (
      agent_role, task_type, input_data, status, priority, attempts, recovery_state,
      lease_token, lease_expires_at, heartbeat_at, lease_generation
    ) VALUES (?, ?, '{}', 'processing', 5, 1, 'ready', ?, ?, ?, 1)
  `).run("system_observer", "agent_registry_snapshot",
    "lease-token-expired-worker-0001", "2026-12-23T11:59:00.000Z", "2026-12-23T11:58:00.000Z");
  return { native, db: new LocalD1(native) };
}

async function loadTask({ db, taskId }) {
  const row = await db.prepare(`
    SELECT id, agent_role, status, recovery_state, next_attempt_at, lease_generation
    FROM agent_tasks WHERE id = ? LIMIT 1
  `).bind(taskId).first();
  return row ? {
    id: row.id, agentId: row.agent_role, status: row.status,
    recoveryState: row.recovery_state, nextAttemptAt: row.next_attempt_at,
    leaseGeneration: row.lease_generation
  } : null;
}

test("preview is read-only and explicit recovery pass fences an expired lease in isolated local D1", async () => {
  const { native, db } = fixture();
  const before = native.prepare(`
    SELECT status, recovery_state, lease_token, lease_generation
    FROM agent_tasks WHERE id = 1
  `).get();

  const preview = await runDurableTaskRecoveryPass({ db, now, mode: "preview", limit: 5 });
  assert.equal(preview.mode, "preview");
  assert.equal(preview.candidateCount, 1);
  assert.equal(preview.recoveryInvoked, false);
  assert.equal(preview.automaticTriggerEnabled, false);
  assert.equal(preview.candidates[0].reason, "expired_lease");
  assert.deepEqual(native.prepare(`
    SELECT status, recovery_state, lease_token, lease_generation
    FROM agent_tasks WHERE id = 1
  `).get(), before);

  const recovered = await runDurableTaskRecoveryPass({
    db, now, mode: "recover", limit: 5, loadTask, handlers: {},
    scanCandidates: scanDurableTaskRecoveryCandidates,
    coordinateBatch: args => coordinateDurableTaskRecoveryBatch({
      ...args, recoverExpired: recoverExpiredAgentTaskLease
    })
  });
  assert.equal(recovered.recoveryInvoked, true);
  assert.equal(recovered.automaticTriggerEnabled, false);
  assert.equal(recovered.coordination.results[0].action, "recovery_classified");
  assert.equal(recovered.coordination.results[0].recovery.recovered, true);
  assert.equal(recovered.coordination.results[0].recovery.decision, "reclaim_ready");
  assert.equal(recovered.coordination.results[0].recovery.retryScheduled, true);

  const after = native.prepare(`
    SELECT status, recovery_state, next_attempt_at, lease_token,
      lease_expires_at, lease_generation
    FROM agent_tasks WHERE id = 1
  `).get();
  assert.equal(after.status, "queued");
  assert.equal(after.recovery_state, "retry_wait");
  assert.ok(Date.parse(after.next_attempt_at) > Date.parse(now));
  assert.equal(after.lease_token, null);
  assert.equal(after.lease_expires_at, null);
  assert.equal(after.lease_generation, 2);
  native.close();
});
