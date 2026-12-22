import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { claimAgentTaskReconciliationLease } from "../src/agents/agent-task-reconciliation-lease-store.js";
import { resolveAgentTaskEffectWithReconciliationLease } from "../src/agents/agent-task-reconciliation-resolution.js";

const now = "2026-12-22T12:00:01.000Z";
const token = "a".repeat(64);
const fingerprint = "f".repeat(64);
const claimEvent = "1".repeat(32);
const resolutionEvent = "2".repeat(32);

function createFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-reconciliation-restart-"));
  const databasePath = path.join(directory, "reconciliation.sqlite");

  function open() {
    const sqlite = new DatabaseSync(databasePath);
    sqlite.exec("PRAGMA foreign_keys = ON");
    const db = {
      prepare(sql) {
        return { bind(...values) { return {
          first() { return sqlite.prepare(sql).get(...values) ?? null; },
          run() {
            const result = sqlite.prepare(sql).run(...values);
            return { meta: { changes: Number(result.changes) } };
          }
        }; } };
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

  const initial = open();
  initial.sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      status TEXT NOT NULL,
      recovery_state TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 4,
      next_attempt_at TEXT,
      lease_token TEXT,
      lease_generation INTEGER NOT NULL DEFAULT 7,
      lease_expires_at TEXT
    );
    INSERT INTO agent_tasks
      (id, status, recovery_state, attempts, lease_generation)
    VALUES (42, 'failed', 'awaiting_reconciliation', 4, 7);
  `);
  for (const migration of [
    "0008_durable_agent_task_effect_journal.sql",
    "0011_durable_reconciliation_lease.sql",
    "0012_reconciliation_lease_lifecycle_audit.sql",
    "0013_reconciliation_effect_resolution_audit.sql"
  ]) {
    initial.sqlite.exec(fs.readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
  }
  initial.sqlite.prepare(`
    INSERT INTO agent_task_effects
      (task_id, operation_key, operation_type, request_fingerprint,
       attempt_generation, last_lease_generation, state, created_at, updated_at)
    VALUES (42, 'op-42', 'image.generate', ?, 4, 7, 'unknown', ?, ?)
  `).run(fingerprint, now, now);
  initial.sqlite.close();

  return {
    open,
    cleanup() { fs.rmSync(directory, { recursive: true, force: true }); }
  };
}

// The reconciliation lease generation is independent of the task effect execution generation.
test("reconciliation lease and effect resolution survive process restart without resuming the task", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    const before = { ...connection.sqlite.prepare("SELECT * FROM agent_tasks WHERE id=42").get() };
    const effectLeaseGenerationBefore = connection.sqlite.prepare("SELECT last_lease_generation FROM agent_task_effects WHERE id=1").get().last_lease_generation;
    const claim = await claimAgentTaskReconciliationLease({
      db: connection.db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => token, eventIdFactory: () => claimEvent
    });
    assert.equal(claim.claimed, true);
    assert.equal(claim.lease.generation, 1);
    connection.sqlite.close();

    // Simulate a process restart: reopen the same on-disk database and use only
    // the persisted lease/effect state plus the owner's retained lease receipt.
    connection = fixture.open();
    const resolved = await resolveAgentTaskEffectWithReconciliationLease({
      db: connection.db, taskId: 42, effectId: 1, actorId: "owner",
      token, generation: claim.lease.generation,
      operationKey: "op-42", requestFingerprint: fingerprint,
      resolution: "applied", now,
      eventIdFactory: () => resolutionEvent
    });

    assert.equal(resolved.resolved, true);
    assert.equal(resolved.state, "reconciled_applied");
    assert.equal(resolved.taskResumed, false);
    assert.equal(resolved.retryScheduled, false);
    assert.equal(resolved.providerInvoked, false);
    assert.deepEqual({ ...connection.sqlite.prepare("SELECT * FROM agent_tasks WHERE id=42").get() }, before);
    assert.equal(connection.sqlite.prepare("SELECT state FROM agent_task_effects WHERE id=1").get().state, "reconciled_applied");
    assert.equal(connection.sqlite.prepare("SELECT last_lease_generation FROM agent_task_effects WHERE id=1").get().last_lease_generation, effectLeaseGenerationBefore);
    assert.deepEqual(
      connection.sqlite.prepare("SELECT from_state, to_state FROM agent_task_effect_events WHERE task_id=42 ORDER BY rowid")
        .all().map(row => [row.from_state, row.to_state]),
      [[null, "unknown"], ["unknown", "reconciled_applied"]]
    );
    assert.deepEqual(
      connection.sqlite.prepare("SELECT event_type FROM agent_task_reconciliation_audit ORDER BY observed_at, event_id")
        .all().map(row => row.event_type),
      ["lease_claimed", "effect_resolved"]
    );
    assert.equal(connection.sqlite.prepare("SELECT lease_token FROM agent_task_reconciliation_leases WHERE task_id=42").get().lease_token, null);

    const replay = await resolveAgentTaskEffectWithReconciliationLease({
      db: connection.db, taskId: 42, effectId: 1, actorId: "owner",
      token, generation: claim.lease.generation,
      operationKey: "op-42", requestFingerprint: fingerprint,
      resolution: "applied", now,
      eventIdFactory: () => "3".repeat(32)
    });
    assert.equal(replay.resolved, false);
    assert.equal(connection.sqlite.prepare("SELECT COUNT(*) AS n FROM agent_task_reconciliation_audit WHERE event_type='effect_resolved'").get().n, 1);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});
