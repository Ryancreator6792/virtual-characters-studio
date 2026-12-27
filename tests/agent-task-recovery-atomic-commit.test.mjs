import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

import { commitExpiredLeaseRecoveryWithAudit } from "../src/agents/agent-task-recovery-atomic-commit.js";

const migration = `
CREATE TABLE agent_tasks (
  id INTEGER PRIMARY KEY,
  agent_role TEXT NOT NULL,
  status TEXT NOT NULL,
  recovery_state TEXT NOT NULL,
  next_attempt_at TEXT,
  error_message TEXT,
  completed_at TEXT,
  lease_token TEXT,
  lease_generation INTEGER NOT NULL,
  lease_expires_at TEXT,
  heartbeat_at TEXT,
  attempts INTEGER NOT NULL
);
CREATE TABLE agent_task_effects (
  task_id INTEGER NOT NULL,
  state TEXT NOT NULL,
  error_class TEXT,
  updated_at TEXT,
  resolved_at TEXT,
  last_lease_generation INTEGER NOT NULL
);
CREATE TABLE agent_task_recovery_audit (
  event_id TEXT PRIMARY KEY NOT NULL CHECK (
    length(event_id) = 32 AND event_id NOT GLOB '*[^0-9a-f]*'
  ),
  task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  agent_id TEXT NOT NULL CHECK (length(agent_id) BETWEEN 1 AND 128),
  stage TEXT NOT NULL CHECK (stage IN ('dry_run', 'preview', 'recover')),
  decision TEXT NOT NULL CHECK (decision IN (
    'skip', 'defer', 'requires_recovery_classification',
    'eligible_for_executor_preflight', 'reclaim_ready',
    'awaiting_reconciliation', 'dead_letter', 'error',
    'execution_attempted', 'unspecified'
  )),
  reason_code TEXT NOT NULL CHECK (reason_code IN (
    'task_not_found', 'task_identity_mismatch', 'lease_not_expired',
    'expired_lease_requires_side_effect_journal_and_retry_policy',
    'due_retry_still_requires_allowlist_and_authorization_checks',
    'retry_not_due', 'reconciliation_required', 'task_not_recovery_eligible',
    'recovery_failed_closed', 'executor_failed_closed',
    'task_not_found_or_agent_mismatch', 'lease_active',
    'lease_changed_or_already_recovered', 'unspecified'
  )),
  observed_at TEXT NOT NULL
);
`;
const markerMigration = readFileSync(
  new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url),
  "utf8"
);

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(migration);
  sqlite.exec(markerMigration);
  sqlite.prepare(`
    INSERT INTO agent_tasks (
      id, agent_role, status, recovery_state, lease_token,
      lease_generation, lease_expires_at, heartbeat_at, attempts
    ) VALUES (41, 'system_observer', 'processing', 'ready', ?, 7, ?, ?, 2)
  `).run("lease-token-123456789", "2026-12-22T00:00:00.000Z", "2026-12-21T23:00:00.000Z");

  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return { run: () => {
            const result = sqlite.prepare(sql).run(...values);
            return { meta: { changes: Number(result.changes) } };
          } };
        }
      };
    },
    batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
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
  return { sqlite, db };
}

const expected = {
  taskId: 41,
  agentId: "system_observer",
  leaseToken: "lease-token-123456789",
  leaseGeneration: 7,
  leaseExpiresAt: "2026-12-22T00:00:00.000Z",
  attempts: 2
};
const now = "2026-12-22T00:01:00.000Z";
const eventIdFactory = () => "a".repeat(32);

test("commits the fenced task transition and its audit row as one atomic batch", async () => {
  const { sqlite, db } = fixture();
  try {
    const result = await commitExpiredLeaseRecoveryWithAudit({
      db, expected,
      transition: {
        decision: "reclaim_ready",
        reason: "expired_lease_requires_side_effect_journal_and_retry_policy",
        nextAttemptAt: "2026-12-22T00:02:00.000Z"
      },
      now, eventIdFactory
    });
    assert.equal(result.committed, true);
    const task = sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 41").get();
    const audit = sqlite.prepare("SELECT * FROM agent_task_recovery_audit WHERE task_id = 41").get();
    assert.equal(task.status, "queued");
    assert.equal(task.recovery_state, "retry_wait");
    assert.equal(task.lease_token, null);
    assert.equal(task.lease_generation, 8);
    assert.equal(task.recovery_transition_id, null);
    assert.equal(audit.event_id, "a".repeat(32));
    assert.equal(audit.stage, "recover");
    assert.equal(audit.decision, "reclaim_ready");
    assert.equal(audit.observed_at, now);
  } finally {
    sqlite.close();
  }
});

test("stale lease identity changes neither task state nor audit history", async () => {
  const { sqlite, db } = fixture();
  try {
    const result = await commitExpiredLeaseRecoveryWithAudit({
      db, expected: { ...expected, leaseGeneration: 6 },
      transition: {
        decision: "dead_letter",
        reason: "unspecified",
        nextAttemptAt: null
      },
      now, eventIdFactory
    });
    assert.equal(result.committed, false);
    assert.equal(sqlite.prepare("SELECT status FROM agent_tasks WHERE id = 41").get().status, "processing");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("commit-time recovery-state fence rejects a task that left ready state", async () => {
  const { sqlite, db } = fixture();
  try {
    sqlite.prepare("UPDATE agent_tasks SET recovery_state = 'awaiting_reconciliation' WHERE id = 41").run();
    const result = await commitExpiredLeaseRecoveryWithAudit({
      db, expected,
      transition: {
        decision: "dead_letter",
        reason: "unspecified",
        nextAttemptAt: null
      },
      now, eventIdFactory
    });
    assert.equal(result.committed, false);
    assert.equal(result.reason, "lease_changed_or_already_recovered");
    const task = sqlite.prepare("SELECT status, recovery_state, lease_token, lease_generation FROM agent_tasks WHERE id = 41").get();
    assert.equal(task.status, "processing");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    assert.equal(task.lease_token, expected.leaseToken);
    assert.equal(task.lease_generation, expected.leaseGeneration);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("audit insert failure rolls back the preceding task mutation", async () => {
  const { sqlite, db } = fixture();
  try {
    sqlite.exec(`
      CREATE TRIGGER reject_recovery_audit
      BEFORE INSERT ON agent_task_recovery_audit
      BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END;
    `);
    await assert.rejects(() => commitExpiredLeaseRecoveryWithAudit({
      db, expected,
      transition: {
        decision: "awaiting_reconciliation",
        reason: "reconciliation_required",
        nextAttemptAt: null
      },
      now, eventIdFactory
    }), /synthetic audit failure/);

    const task = sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 41").get();
    assert.equal(task.status, "processing");
    assert.equal(task.lease_token, expected.leaseToken);
    assert.equal(task.lease_generation, expected.leaseGeneration);
    assert.equal(task.recovery_transition_id, null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("rejects future leases, unsupported transitions, and malformed event IDs before writing", async () => {
  const { sqlite, db } = fixture();
  try {
    await assert.rejects(() => commitExpiredLeaseRecoveryWithAudit({
      db, expected: { ...expected, leaseExpiresAt: "2026-12-22T00:02:00.000Z" },
      transition: { decision: "dead_letter", reason: "unspecified", nextAttemptAt: null },
      now, eventIdFactory
    }), /Only an expired lease/);
    await assert.rejects(() => commitExpiredLeaseRecoveryWithAudit({
      db, expected,
      transition: { decision: "execute_now", reason: "unspecified", nextAttemptAt: null },
      now, eventIdFactory
    }), /Unsupported recovery transition/);
    await assert.rejects(() => commitExpiredLeaseRecoveryWithAudit({
      db, expected,
      transition: { decision: "dead_letter", reason: "unspecified", nextAttemptAt: null },
      now, eventIdFactory: () => "bad"
    }), /invalid ID/);
    assert.equal(sqlite.prepare("SELECT status FROM agent_tasks WHERE id = 41").get().status, "processing");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("reclaim is fenced when a side effect becomes ambiguous after preflight", async () => {
  const { sqlite, db } = fixture();
  try {
    sqlite.prepare(`
      INSERT INTO agent_task_effects (
        task_id, state, error_class, updated_at, resolved_at, last_lease_generation
      ) VALUES (41, 'dispatching', NULL, ?, NULL, 7)
    `).run(now);

    const result = await commitExpiredLeaseRecoveryWithAudit({
      db,
      expected,
      transition: {
        decision: "reclaim_ready",
        reason: "expired_lease_requires_side_effect_journal_and_retry_policy",
        nextAttemptAt: "2026-12-22T00:02:00.000Z"
      },
      now,
      eventIdFactory
    });

    assert.equal(result.committed, false);
    assert.equal(result.reason, "lease_changed_or_already_recovered");
    const task = sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 41").get();
    assert.equal(task.status, "processing");
    assert.equal(task.recovery_state, "ready");
    assert.equal(task.lease_token, expected.leaseToken);
    assert.equal(task.lease_generation, expected.leaseGeneration);
    assert.equal(sqlite.prepare(
      "SELECT state FROM agent_task_effects WHERE task_id = 41"
    ).get().state, "dispatching");
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM agent_task_recovery_audit"
    ).get().count, 0);
  } finally {
    sqlite.close();
  }
});
