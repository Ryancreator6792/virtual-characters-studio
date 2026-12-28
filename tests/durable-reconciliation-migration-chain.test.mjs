import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const migrationRoot = new URL("../migrations/", import.meta.url);
const migrationNames = [
  "0006_durable_agent_task_recovery.sql",
  "0007_durable_agent_task_queue_inbox.sql",
  "0008_durable_agent_task_effect_journal.sql",
  "0009_durable_task_recovery_audit.sql",
  "0010_atomic_recovery_audit_transition.sql",
  "0011_durable_reconciliation_lease.sql",
  "0012_reconciliation_lease_lifecycle_audit.sql",
  "0013_reconciliation_effect_resolution_audit.sql",
  "0014_owner_reconciliation_approval_consumption.sql",
  "0015_owner_reconciliation_atomic_commit.sql",
  "0016_manual_resume_authorization.sql",
  "0017_manual_resume_audit_invariants.sql",
  "0018_owner_reconciliation_approval_expiry_invariant.sql",
  "0019_monotonic_queue_inbox_heartbeats.sql"
];

const readSql = async path => readFile(new URL(path, migrationRoot), "utf8");

test("migrations 0006-0019 apply in order and preserve the legacy task baseline", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec("PRAGMA foreign_keys = ON");
    sqlite.exec(await readSql(
      "agent-queue-durable-recovery-audit-proof-nonprod/0000_create_agent_task_legacy_baseline.sql"
    ));

    const legacyColumns = [
      "id", "project_id", "character_id", "content_id", "agent_role",
      "task_type", "input_data", "output_data", "status", "priority",
      "attempts", "error_message", "created_at", "started_at", "completed_at"
    ];
    const projection = legacyColumns.join(", ");
    const before = sqlite.prepare(
      "SELECT " + projection + " FROM agent_tasks ORDER BY id"
    ).all();

    for (const name of migrationNames) {
      sqlite.exec(await readSql(name));
    }

    const after = sqlite.prepare(
      "SELECT " + projection + " FROM agent_tasks ORDER BY id"
    ).all();
    assert.deepEqual(after, before, "Migrations must preserve all legacy task values");

    const recoveryStates = sqlite.prepare(
      "SELECT id, recovery_state FROM agent_tasks ORDER BY id"
    ).all().map(row => ({ id: row.id, recovery_state: row.recovery_state }));
    assert.deepEqual(
      recoveryStates,
      [101, 102, 103, 104].map(id => ({ id, recovery_state: "legacy" })),
      "Existing tasks must remain classified as legacy, not silently become retryable"
    );

    const tables = new Set(sqlite.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table'"
    ).all().map(row => row.name));
    for (const name of [
      "agent_task_queue_inbox",
      "agent_task_effects",
      "agent_task_recovery_audit",
      "agent_task_reconciliation_leases",
      "agent_task_reconciliation_audit",
      "owner_reconciliation_approvals",
      "owner_reconciliation_approval_audit",
      "owner_reconciliation_resolution_commits",
      "owner_manual_resume_authorizations",
      "owner_manual_resume_authorization_audit"
    ]) {
      assert.ok(tables.has(name), "Missing table after full migration chain: " + name);
    }

    const recoveryColumns = new Set(sqlite.prepare(
      "PRAGMA table_info(agent_tasks)"
    ).all().map(column => column.name));
    assert.ok(recoveryColumns.has("recovery_transition_id"));
    const inboxColumns = new Set(sqlite.prepare(
      "PRAGMA table_info(agent_task_queue_inbox)"
    ).all().map(column => column.name));
    assert.ok(inboxColumns.has("heartbeat_at"));

    const approvalColumns = new Set(sqlite.prepare(
      "PRAGMA table_info(owner_reconciliation_approvals)"
    ).all().map(column => column.name));
    assert.ok(approvalColumns.has("consumption_event_id"));
    const expiryTriggers = new Set(sqlite.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'trigger'"
    ).all().map(row => row.name));
    assert.ok(expiryTriggers.has("owner_reconciliation_approvals_canonical_expiry_insert"));
    assert.ok(expiryTriggers.has("owner_reconciliation_approvals_canonical_expiry_update"));

    const auditEvent = "a".repeat(32);
    const issuedAt = "2026-12-25T10:00:00.000Z";
    const expiresAt = "2026-12-25T10:10:00.000Z";
    sqlite.prepare(
      "INSERT INTO agent_task_reconciliation_audit " +
      "(event_id, task_id, actor_id, event_type, generation, expires_at, observed_at) " +
      "VALUES (?, 104, 'owner', 'effect_resolved', 1, ?, ?)"
    ).run(auditEvent, expiresAt, issuedAt);

    const authorizationId = "manual-resume-auth-0001";
    const digest = "b".repeat(64);
    sqlite.prepare(
      "INSERT INTO owner_manual_resume_authorizations " +
      "(authorization_id, owner_id, task_id, scope, inspection_digest, issued_at, expires_at) " +
      "VALUES (?, 'owner', 104, 'manual_resume', ?, ?, ?)"
    ).run(authorizationId, digest, issuedAt, expiresAt);

    sqlite.prepare(
      "INSERT INTO owner_manual_resume_authorization_audit " +
      "(event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at) " +
      "VALUES ('manual-resume-event-0001', ?, 'owner', 104, ?, 'issued', ?)"
    ).run(authorizationId, digest, issuedAt);

    assert.throws(() => sqlite.prepare(
      "UPDATE owner_manual_resume_authorizations " +
      "SET consumed_at = ?, consumed_by = 'owner' WHERE authorization_id = ?"
    ).run(expiresAt, authorizationId), /out-of-window|Invalid/i);

    const consumedAt = "2026-12-25T10:05:00.000Z";
    sqlite.prepare(
      "UPDATE owner_manual_resume_authorizations " +
      "SET consumed_at = ?, consumed_by = 'owner' WHERE authorization_id = ?"
    ).run(consumedAt, authorizationId);

    sqlite.prepare(
      "INSERT INTO owner_manual_resume_authorization_audit " +
      "(event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at) " +
      "VALUES ('manual-resume-event-0002', ?, 'owner', 104, ?, 'consumed', ?)"
    ).run(authorizationId, digest, consumedAt);

    assert.throws(() => sqlite.prepare(
      "INSERT INTO owner_manual_resume_authorization_audit " +
      "(event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at) " +
      "VALUES ('manual-resume-event-0003', ?, 'owner', 104, ?, 'consumed', ?)"
    ).run(authorizationId, digest, consumedAt), /UNIQUE constraint failed/);

    assert.throws(() => sqlite.prepare(
      "UPDATE owner_manual_resume_authorization_audit SET owner_id = 'tampered'"
    ).run(), /append-only/i);
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    sqlite.close();
  }
});
