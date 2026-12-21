import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  persistDurableRecoveryDecisionAudit
} from "../src/agents/agent-task-recovery-audit-store.js";

const migration = fs.readFileSync(
  new URL("../migrations/0009_durable_task_recovery_audit.sql", import.meta.url),
  "utf8"
);
const observedAt = "2026-12-22T00:00:00.000Z";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      agent_role TEXT NOT NULL,
      status TEXT NOT NULL
    );
    INSERT INTO agent_tasks (id, agent_role, status) VALUES
      (1, 'system_observer', 'queued'),
      (2, 'system_observer', 'failed');
  `);
  sqlite.exec(migration);
  return {
    sqlite,
    prepare(sql) {
      return {
        bind(...values) {
          return { run: () => sqlite.prepare(sql).run(...values) };
        }
      };
    },
    batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec("COMMIT");
        return Promise.resolve(results);
      } catch (error) {
        sqlite.exec("ROLLBACK");
        return Promise.reject(error);
      }
    }
  };
}

function audit(records) {
  return { mode: "preview", observedAt, recordCount: records.length, records };
}
function record(taskId, overrides = {}) {
  return {
    taskId, agentId: "system_observer", stage: "preview",
    decision: "defer", reason: "retry_not_due", ...overrides
  };
}
function ids() {
  let value = 0;
  return () => (++value).toString(16).padStart(32, "0");
}

test("persists bounded normalized records atomically with minimal fields", async () => {
  const db = database();
  const result = await persistDurableRecoveryDecisionAudit({
    db, audit: audit([record(1), record(2, { decision: "skip", reason: "task_not_recovery_eligible" })]),
    eventIdFactory: ids()
  });
  assert.equal(result.persisted, 2);
  const rows = db.sqlite.prepare("SELECT * FROM agent_task_recovery_audit ORDER BY task_id").all();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].reason_code, "retry_not_due");
  assert.equal("payload_json" in rows[0], false);
  assert.deepEqual(db.sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  db.sqlite.close();
});

test("append-only triggers reject updates and deletes", async () => {
  const db = database();
  await persistDurableRecoveryDecisionAudit({
    db, audit: audit([record(1)]), eventIdFactory: ids()
  });
  const eventId = db.sqlite.prepare("SELECT event_id FROM agent_task_recovery_audit").get().event_id;
  assert.throws(() => db.sqlite.prepare(
    "UPDATE agent_task_recovery_audit SET decision = 'skip' WHERE event_id = ?"
  ).run(eventId), /append-only/);
  assert.throws(() => db.sqlite.prepare(
    "DELETE FROM agent_task_recovery_audit WHERE event_id = ?"
  ).run(eventId), /append-only/);
  db.sqlite.close();
});

test("batch failure rolls back all records and duplicate event IDs fail closed", async () => {
  const db = database();
  const duplicateIds = () => "a".repeat(32);
  await assert.rejects(() => persistDurableRecoveryDecisionAudit({
    db, audit: audit([record(1), record(2)]), eventIdFactory: duplicateIds
  }), /invalid or duplicate ID/);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);

  await assert.rejects(() => persistDurableRecoveryDecisionAudit({
    db, audit: audit([record(1), record(999)]), eventIdFactory: ids()
  }), /FOREIGN KEY constraint failed/);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);
  db.sqlite.close();
});

test("rejects malformed, oversized, duplicate, or sensitive free-form values", async () => {
  const db = database();
  await assert.rejects(() => persistDurableRecoveryDecisionAudit({
    db, audit: audit([record(1, { reason: "user@example.com" })]), eventIdFactory: ids()
  }), /failed validation/);
  await assert.rejects(() => persistDurableRecoveryDecisionAudit({
    db, audit: audit([record(1), record(1)]), eventIdFactory: ids()
  }), /duplicate task IDs/);
  await assert.rejects(() => persistDurableRecoveryDecisionAudit({
    db, audit: { ...audit([]), observedAt: "not-a-date" }, eventIdFactory: ids()
  }), /valid bounded/);
  await assert.rejects(() => persistDurableRecoveryDecisionAudit({
    db, audit: audit(Array.from({ length: 26 }, (_, i) => record(i + 1))), eventIdFactory: ids()
  }), /valid bounded/);
  db.sqlite.close();
});
