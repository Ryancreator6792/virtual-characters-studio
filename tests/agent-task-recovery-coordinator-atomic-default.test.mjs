import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

import {
  coordinateDurableTaskRecoveryBatch
} from "../src/agents/agent-task-recovery-coordinator.js";

const migrationRoot = new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/", import.meta.url);
const readMigration = name => readFile(new URL(name, migrationRoot), "utf8");
const now = "2026-12-22T01:00:00.000Z";
const leaseToken = "synthetic-coordinator-lease-123";

function createD1Adapter(sqlite) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first() {
              return sqlite.prepare(sql).get(...values) ?? null;
            },
            all() {
              return { results: sqlite.prepare(sql).all(...values) };
            },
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
}

test("default coordinator recovery commits the fenced lease and audit atomically", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  try {
    for (const migration of [
      "0000_create_agent_task_legacy_baseline.sql",
      "0006_durable_agent_task_recovery.sql",
      "0007_durable_agent_task_queue_inbox.sql",
      "0008_durable_agent_task_effect_journal.sql",
      "0009_durable_task_recovery_audit.sql"
    ]) sqlite.exec(await readMigration(migration));
    sqlite.exec(await readFile(new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url), "utf8"));

    sqlite.prepare(`
      UPDATE agent_tasks
      SET agent_role = 'system_observer', status = 'processing',
        recovery_state = 'ready', attempts = 1, lease_token = ?,
        lease_generation = 4, lease_expires_at = ?
      WHERE id = 102
    `).run(leaseToken, "2026-12-22T00:45:00.000Z");

    const db = createD1Adapter(sqlite);
    let executions = 0;
    const result = await coordinateDurableTaskRecoveryBatch({
      db,
      candidates: [{ taskId: 102, agentId: "system_observer", leaseGeneration: 4 }],
      loadTask: async () => ({
        id: 102, agentId: "system_observer", status: "processing",
        recoveryState: "ready", leaseGeneration: 4, nextAttemptAt: null
      }),
      executeTask: async () => { executions += 1; return { executed: true }; },
      now,
      random: () => 0.5
    });

    assert.equal(result.results[0].action, "recovery_classified");
    assert.equal(result.results[0].recovery.recovered, true);
    assert.equal(result.results[0].recovery.decision, "reclaim_ready");
    assert.equal(executions, 0);

    const task = sqlite.prepare("SELECT status, recovery_state, lease_token, lease_generation, recovery_transition_id FROM agent_tasks WHERE id = 102").get();
    assert.equal(task.status, "queued");
    assert.equal(task.recovery_state, "retry_wait");
    assert.equal(task.lease_token, null);
    assert.equal(task.lease_generation, 5);
    assert.equal(task.recovery_transition_id, null);

    const audits = sqlite.prepare("SELECT stage, decision, reason_code FROM agent_task_recovery_audit WHERE task_id = 102").all();
    assert.equal(audits.length, 1);
    assert.equal(audits[0].stage, "recover");
    assert.equal(audits[0].decision, "reclaim_ready");
  } finally {
    sqlite.close();
  }
});
