import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const migrations = [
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
  "0017_manual_resume_audit_invariants.sql"
];
const expectedMigrationLedger = [
  "0001_initial_schema.sql",
  "0002_character_profiles.sql",
  "0003_ai_budget_reservations.sql",
  "0004_image_jobs.sql",
  "0005_owner_companion_permissions.sql",
  ...migrations
];
const migrationRoot = new URL("../migrations/", import.meta.url);
const readSql = file => fs.readFileSync(new URL(file, migrationRoot), "utf8");
const tables = [
  "d1_migrations", "agent_tasks", "agent_task_queue_inbox", "agent_task_effects", "agent_task_effect_events",
  "agent_task_recovery_audit", "agent_task_reconciliation_leases", "agent_task_reconciliation_audit",
  "owner_reconciliation_approvals", "owner_reconciliation_approval_audit",
  "owner_reconciliation_resolution_commits", "owner_manual_resume_authorizations",
  "owner_manual_resume_authorization_audit"
];
const counts = db => Object.fromEntries(tables.map(name => [
  name, Number(db.prepare("SELECT COUNT(*) AS n FROM " + name).get().n)
]));

test("durable migration data, schema, migration ledger, and integrity protections survive SQLite backup and restore", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-durable-backup-"));
  const sourcePath = path.join(dir, "source.sqlite");
  const backupPath = path.join(dir, "backup.sqlite");
  let source;
  let restored;
  try {
    source = new DatabaseSync(sourcePath);
    source.exec("PRAGMA foreign_keys = ON;");
    source.exec(readSql("agent-queue-durable-recovery-audit-proof-nonprod/0000_create_agent_task_legacy_baseline.sql"));
    for (const file of migrations) source.exec(readSql(file));

    source.exec("CREATE TABLE d1_migrations (name TEXT PRIMARY KEY NOT NULL, applied_at INTEGER NOT NULL);");
    const insertMigration = source.prepare("INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)");
    expectedMigrationLedger.forEach((name, index) => insertMigration.run(name, 1000 + index));
    const ledgerBefore = source.prepare("SELECT name, applied_at FROM d1_migrations ORDER BY name").all();

    const legacyBefore = source.prepare("SELECT * FROM agent_tasks ORDER BY id").all();
    const at = "2026-12-25T10:00:00.000Z";
    const until = "2026-12-25T10:10:00.000Z";
    source.prepare("INSERT INTO agent_task_queue_inbox (event_id, task_id, idempotency_key, state, attempt_count, outcome, received_at, processed_at) VALUES (?, 104, ?, 'processed', 1, 'completed', ?, ?)")
      .run("restore-inbox-event-0001", "task:104:restore:v1", at, until);
    const effectId = Number(source.prepare("INSERT INTO agent_task_effects (task_id, operation_key, operation_type, request_fingerprint, attempt_generation, last_lease_generation, state, created_at, updated_at) VALUES (104, ?, 'provider.request', ?, 1, 1, 'prepared', ?, ?)")
      .run("restore-proof:operation", "a".repeat(64), at, at).lastInsertRowid);
    source.prepare("INSERT INTO agent_task_recovery_audit (event_id, task_id, agent_id, stage, decision, reason_code, observed_at, created_at) VALUES (?, 104, 'scriptwriter', 'preview', 'skip', 'task_not_recovery_eligible', ?, ?)")
      .run("a".repeat(32), at, at);

    const authId = "restore-manual-auth-0001";
    const digest = "b".repeat(64);
    source.prepare("INSERT INTO owner_manual_resume_authorizations (authorization_id, owner_id, task_id, scope, inspection_digest, issued_at, expires_at) VALUES (?, 'owner', 104, 'manual_resume', ?, ?, ?)")
      .run(authId, digest, at, until);
    source.prepare("INSERT INTO owner_manual_resume_authorization_audit (event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at) VALUES ('restore-manual-event-0001', ?, 'owner', 104, ?, 'issued', ?)")
      .run(authId, digest, at);

    const schemaSql = "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name";
    const schema = source.prepare(schemaSql).all();
    const rowCounts = counts(source);
    const inbox = source.prepare("SELECT * FROM agent_task_queue_inbox WHERE event_id = ?").get("restore-inbox-event-0001");
    const effect = source.prepare("SELECT * FROM agent_task_effects WHERE id = ?").get(effectId);
    const effectEvents = source.prepare("SELECT * FROM agent_task_effect_events WHERE effect_id = ? ORDER BY rowid").all();

    source.prepare("VACUUM INTO ?").run(backupPath);
    source.close();
    source = null;
    const backupBytes = fs.readFileSync(backupPath);
    assert.ok(backupBytes.length > 0);
    const backupSha256 = crypto.createHash("sha256").update(backupBytes).digest("hex");
    assert.match(backupSha256, /^[a-f0-9]{64}$/);

    restored = new DatabaseSync(backupPath);
    restored.exec("PRAGMA foreign_keys = ON;");

    assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(restored.prepare("PRAGMA foreign_key_check").all(), []);
    assert.deepEqual(restored.prepare(schemaSql).all(), schema);
    assert.deepEqual(counts(restored), rowCounts);
    assert.deepEqual(restored.prepare("SELECT name, applied_at FROM d1_migrations ORDER BY name").all(), ledgerBefore);
    assert.deepEqual(
      restored.prepare("SELECT name FROM d1_migrations ORDER BY name").all().map(row => row.name).sort(),
      [...expectedMigrationLedger].sort()
    );
    assert.deepEqual(restored.prepare("SELECT * FROM agent_tasks ORDER BY id").all(), legacyBefore);
    assert.deepEqual(restored.prepare("SELECT * FROM agent_task_queue_inbox WHERE event_id = ?").get("restore-inbox-event-0001"), inbox);
    assert.deepEqual(restored.prepare("SELECT * FROM agent_task_effects WHERE id = ?").get(effectId), effect);
    assert.deepEqual(restored.prepare("SELECT * FROM agent_task_effect_events WHERE effect_id = ? ORDER BY rowid").all(), effectEvents);
    assert.equal(restored.prepare("SELECT COUNT(*) AS n FROM owner_manual_resume_authorization_audit WHERE authorization_id = ?").get(authId).n, 1);
    assert.throws(() => restored.prepare("UPDATE agent_task_recovery_audit SET reason_code = 'unspecified' WHERE event_id = ?").run("a".repeat(32)), /append-only/i);
    assert.throws(() => restored.prepare("UPDATE agent_task_effect_events SET event_type = 'tampered' WHERE effect_id = ?").run(effectId), /append-only/i);
    assert.throws(() => restored.prepare("DELETE FROM owner_manual_resume_authorization_audit WHERE authorization_id = ?").run(authId), /append-only/i);
  } finally {
    try { source?.close(); } catch {}
    try { restored?.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
