import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

import {
  recoverExpiredAgentTaskLeaseWithAtomicAudit
} from "../src/agents/agent-task-recovery-atomic-integration.js";

const migrationRoot = new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/", import.meta.url);
const readMigration = name => readFile(new URL(name, migrationRoot), "utf8");
const now = "2026-12-22T01:00:00.000Z";
const leaseToken = "synthetic-lease-token-123456";
const eventIdFactory = () => "b".repeat(32);

function createD1Adapter(sqlite, beforeBatch = null) {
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
      if (beforeBatch) await beforeBatch();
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

async function fixture({ attempts = 1, beforeBatch = null } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const migration of [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0008_durable_agent_task_effect_journal.sql",
    "0009_durable_task_recovery_audit.sql"
  ]) sqlite.exec(await readMigration(migration));
  sqlite.exec(await readFile(new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url), "utf8"));

  sqlite.prepare(`
    UPDATE agent_tasks
    SET agent_role = 'system_observer', status = 'processing',
      recovery_state = 'ready', attempts = ?, lease_token = ?,
      lease_generation = 4, lease_expires_at = ?,
      heartbeat_at = '2026-12-22T00:30:00.000Z'
    WHERE id = 102
  `).run(attempts, leaseToken, "2026-12-22T00:45:00.000Z");

  return { sqlite, db: createD1Adapter(sqlite, beforeBatch) };
}

function addEffect(sqlite, state) {
  sqlite.prepare(`
    INSERT INTO agent_task_effects (
      task_id, operation_key, operation_type, request_fingerprint,
      attempt_generation, last_lease_generation, state, created_at, updated_at
    ) VALUES (102, ?, 'provider.request', ?, 4, 4, 'prepared', ?, ?)
  `).run("synthetic-effect", "a".repeat(64), now, now);
  if (state !== "prepared") {
    sqlite.prepare(`
      UPDATE agent_task_effects SET state = ?, updated_at = ? WHERE task_id = 102
    `).run(state, now);
  }
}

function taskRow(sqlite) {
  return sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 102").get();
}

function auditRows(sqlite) {
  return sqlite.prepare("SELECT * FROM agent_task_recovery_audit WHERE task_id = 102").all();
}

function effectRows(sqlite) {
  return sqlite.prepare("SELECT * FROM agent_task_effects WHERE task_id = 102 ORDER BY id").all();
}

test("prepared journal evidence permits only a policy-bounded atomic retry transition", async () => {
  const { sqlite, db } = await fixture();
  try {
    addEffect(sqlite, "prepared");
    const result = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now,
      random: () => 0.5, eventIdFactory
    });
    assert.equal(result.recovered, true);
    assert.equal(result.decision, "reclaim_ready");
    assert.equal(result.sideEffectOutcome, "not_started");
    assert.equal(result.retryScheduled, true);
    assert.equal(taskRow(sqlite).status, "queued");
    assert.equal(taskRow(sqlite).recovery_state, "retry_wait");
    assert.equal(taskRow(sqlite).lease_token, null);
    assert.equal(taskRow(sqlite).lease_generation, 5);
    assert.equal(auditRows(sqlite).length, 1);
    assert.equal(auditRows(sqlite)[0].decision, "reclaim_ready");
  } finally {
    sqlite.close();
  }
});

test("ambiguous journal evidence overrides a forged caller outcome and is quarantined", async () => {
  const { sqlite, db } = await fixture();
  try {
    addEffect(sqlite, "dispatching");
    const result = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now,
      sideEffectOutcome: "not_applied", eventIdFactory
    });
    assert.equal(result.recovered, true);
    assert.equal(result.decision, "awaiting_reconciliation");
    assert.equal(result.sideEffectOutcome, "unknown");
    assert.equal(result.retryScheduled, false);
    assert.equal(taskRow(sqlite).status, "failed");
    assert.equal(taskRow(sqlite).recovery_state, "awaiting_reconciliation");
    assert.equal(auditRows(sqlite)[0].decision, "awaiting_reconciliation");
    assert.equal(effectRows(sqlite)[0].state, "unknown");
    assert.equal(effectRows(sqlite)[0].last_lease_generation, 5);
    const effectEvents = sqlite.prepare("SELECT from_state, to_state FROM agent_task_effect_events WHERE task_id = 102 ORDER BY rowid").all();
    assert.deepEqual(effectEvents.map(event => [event.from_state, event.to_state]), [[null, "prepared"], ["prepared", "dispatching"], ["dispatching", "unknown"]]);
  } finally {
    sqlite.close();
  }
});

test("non-ready recovery state is rejected before journal classification or commit", async () => {
  const { sqlite, db } = await fixture();
  try {
    sqlite.prepare("UPDATE agent_tasks SET recovery_state = 'awaiting_reconciliation' WHERE id = 102").run();
    const result = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now, eventIdFactory
    });
    assert.equal(result.recovered, false);
    assert.equal(result.reason, "task_not_recovery_eligible");
    assert.equal(taskRow(sqlite).status, "processing");
    assert.equal(taskRow(sqlite).recovery_state, "awaiting_reconciliation");
    assert.equal(auditRows(sqlite).length, 0);
  } finally {
    sqlite.close();
  }
});

test("agent registry retry limit sends exhausted attempts to dead letter", async () => {
  const { sqlite, db } = await fixture({ attempts: 2 });
  try {
    const result = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now, eventIdFactory
    });
    assert.equal(result.recovered, true);
    assert.equal(result.decision, "dead_letter");
    assert.equal(taskRow(sqlite).recovery_state, "dead_letter");
    assert.equal(taskRow(sqlite).status, "failed");
    assert.equal(auditRows(sqlite)[0].decision, "dead_letter");
  } finally {
    sqlite.close();
  }
});

test("a lease changed after journal read is fenced without an audit row", async () => {
  const { sqlite, db } = await fixture({
    beforeBatch: async () => {
      sqlite.prepare("UPDATE agent_tasks SET lease_generation = 5 WHERE id = 102").run();
    }
  });
  try {
    const result = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now, eventIdFactory
    });
    assert.equal(result.recovered, false);
    assert.equal(result.reason, "lease_changed_or_already_recovered");
    assert.equal(taskRow(sqlite).status, "processing");
    assert.equal(auditRows(sqlite).length, 0);
  } finally {
    sqlite.close();
  }
});

test("audit failure rolls back task fencing and ambiguous journal normalization", async () => {
  const { sqlite, db } = await fixture();
  try {
    sqlite.exec(`
      CREATE TRIGGER reject_atomic_recovery_audit
      BEFORE INSERT ON agent_task_recovery_audit
      BEGIN SELECT RAISE(ABORT, 'synthetic audit rejection'); END;
    `);
    addEffect(sqlite, "dispatching");
    await assert.rejects(() => recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now, eventIdFactory
    }), /synthetic audit rejection/);
    assert.equal(taskRow(sqlite).status, "processing");
    assert.equal(taskRow(sqlite).lease_token, leaseToken);
    assert.equal(taskRow(sqlite).lease_generation, 4);
    assert.equal(auditRows(sqlite).length, 0);
    assert.equal(effectRows(sqlite)[0].state, "dispatching");
    assert.equal(effectRows(sqlite)[0].last_lease_generation, 4);
  } finally {
    sqlite.close();
  }
});


test("commit-time journal fence rejects an effect that becomes dispatching after classification", async () => {
  let inserted = false;
  const { sqlite, db } = await fixture({
    beforeBatch: async () => {
      if (inserted) return;
      inserted = true;
      addEffect(sqlite, "dispatching");
    }
  });
  try {
    const result = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db, taskId: 102, agentId: "system_observer", now,
      random: () => 0.5, eventIdFactory
    });

    // The earlier journal read observed no effect and classified this lease
    // as reclaimable. The atomic UPDATE must independently recheck the journal.
    assert.equal(inserted, true);
    assert.equal(result.recovered, false);
    assert.equal(result.reason, "lease_changed_or_already_recovered");
    assert.equal(taskRow(sqlite).status, "processing");
    assert.equal(taskRow(sqlite).recovery_state, "ready");
    assert.equal(taskRow(sqlite).lease_token, leaseToken);
    assert.equal(taskRow(sqlite).lease_generation, 4);
    assert.equal(effectRows(sqlite)[0].state, "dispatching");
    assert.equal(auditRows(sqlite).length, 0);
  } finally {
    sqlite.close();
  }
});
