import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

import { runDurableRecoveryPreviewWithAudit } from "../src/agents/agent-task-recovery-preview-audit.js";

const migrationRoot = new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/", import.meta.url);
const readMigration = name => readFile(new URL(name, migrationRoot), "utf8");

function createD1Adapter(sqlite) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            all() {
              return { results: sqlite.prepare(sql).all(...values) };
            },
            first() {
              return sqlite.prepare(sql).get(...values) ?? null;
            },
            run() {
              return sqlite.prepare(sql).run(...values);
            }
          };
        }
      };
    },
    batch(statements) {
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

async function createFixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const migration of [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0007_durable_agent_task_queue_inbox.sql",
    "0008_durable_agent_task_effect_journal.sql",
    "0009_durable_task_recovery_audit.sql"
  ]) db.exec(await readMigration(migration));

  db.prepare(`
    UPDATE agent_tasks
    SET recovery_state = 'retry_wait', next_attempt_at = ?
    WHERE id = 101
  `).run("2026-12-21T23:00:00.000Z");
  db.prepare(`
    UPDATE agent_tasks
    SET recovery_state = 'ready', lease_token = ?, lease_generation = 1,
        lease_expires_at = ?
    WHERE id = 102
  `).run("synthetic-lease-token", "2026-12-21T23:00:00.000Z");

  return { sqlite: db, d1: createD1Adapter(db) };
}

test("real preview composition persists only normalized audit rows after explicit opt-in", async () => {
  const { sqlite, d1 } = await createFixture();
  const now = "2026-12-22T00:00:00.000Z";

  try {
    const preview = await runDurableRecoveryPreviewWithAudit({ db: d1, now, limit: 10 });
    assert.equal(preview.mode, "dry_run");
    assert.equal(preview.candidateCount, 2);
    assert.equal(preview.persistence.enabled, false);
    assert.equal(preview.databaseMutations, false);
    assert.equal(preview.coordinatorInvoked, false);
    assert.equal(preview.executorInvoked, false);
    assert.equal(preview.automaticTriggerEnabled, false);
    assert.deepEqual(
      preview.audit.records.map(({ taskId, decision }) => ({ taskId, decision })),
      [
        { taskId: 101, decision: "eligible_for_executor_preflight" },
        { taskId: 102, decision: "requires_recovery_classification" }
      ]
    );
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);

    const persisted = await runDurableRecoveryPreviewWithAudit({
      db: d1, now, limit: 10, persistAudit: true
    });
    assert.equal(persisted.persistence.enabled, true);
    assert.equal(persisted.persistence.persisted, 2);
    assert.equal(persisted.databaseMutations, true);
    assert.equal(persisted.coordinatorInvoked, false);
    assert.equal(persisted.executorInvoked, false);
    assert.equal(persisted.automaticTriggerEnabled, false);

    const rows = sqlite.prepare(`
      SELECT task_id, agent_id, stage, decision, reason_code, observed_at
      FROM agent_task_recovery_audit ORDER BY task_id
    `).all();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(row => row.task_id), [101, 102]);
    assert.ok(rows.every(row => row.stage === "dry_run"));
    assert.ok(rows.every(row => row.agent_id === "scriptwriter"));
    assert.ok(rows.every(row => row.observed_at === now));
    assert.deepEqual(rows.map(row => row.decision), [
      "eligible_for_executor_preflight",
      "requires_recovery_classification"
    ]);

    const auditColumns = sqlite.prepare("PRAGMA table_info(agent_task_recovery_audit)")
      .all().map(row => row.name);
    for (const forbidden of ["input_data", "output_data", "checkpoint_json", "lease_token"]) {
      assert.equal(auditColumns.includes(forbidden), false);
    }
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    sqlite.close();
  }
});

test("explicit persistence remains bounded and append-only constraints reject mutation", async () => {
  const { sqlite, d1 } = await createFixture();
  try {
    await runDurableRecoveryPreviewWithAudit({
      db: d1, now: "2026-12-22T00:00:00.000Z", limit: 2, persistAudit: true
    });
    assert.throws(
      () => sqlite.exec("UPDATE agent_task_recovery_audit SET reason_code = 'unspecified'"),
      /append-only/
    );
    assert.throws(
      () => sqlite.exec("DELETE FROM agent_task_recovery_audit"),
      /append-only/
    );
  } finally {
    sqlite.close();
  }
});
