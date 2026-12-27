import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { REQUIRED_MIGRATIONS } from "../scripts/d1-required-migration-ledger.mjs";

const collectorPath = fileURLToPath(new URL("../scripts/collect-d1-independent-restore-evidence.mjs", import.meta.url));
const validatorPath = fileURLToPath(new URL("../scripts/validate-d1-independent-restore-evidence.mjs", import.meta.url));

const sourceDatabase = {
  name: "vcs-source-fixture", id: "1732c15a-699c-46c7-bb8b-53955dc4a124",
  region: "EEUR", identityAssurance: "wrangler_info_verified"
};
const targetDatabase = {
  name: "vcs-target-fixture", id: "2732c15a-699c-46c7-bb8b-53955dc4a124",
  region: "EEUR", identityAssurance: "wrangler_info_verified"
};

function sqlFixture({ extraTask = false, reclaimLegacy = false, missingMigration = null } = {}) {
  const migrations = REQUIRED_MIGRATIONS.filter(name => name !== missingMigration)
    .map(name => "('" + name + "')").join(",\n  ");
  return `
CREATE TABLE d1_migrations (name TEXT PRIMARY KEY);
CREATE TABLE agent_tasks (
  id INTEGER PRIMARY KEY, status TEXT NOT NULL, recovery_state TEXT NOT NULL,
  lease_token TEXT, lease_expires_at TEXT, lease_generation INTEGER NOT NULL
);
CREATE TABLE agent_task_events (event_id TEXT PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES agent_tasks(id));
CREATE TABLE agent_task_outbox (event_id TEXT PRIMARY KEY REFERENCES agent_task_events(event_id), task_id INTEGER NOT NULL REFERENCES agent_tasks(id));
CREATE TABLE agent_task_effects (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES agent_tasks(id));
CREATE TABLE agent_task_effect_events (event_id TEXT PRIMARY KEY, effect_id INTEGER NOT NULL REFERENCES agent_task_effects(id), task_id INTEGER NOT NULL REFERENCES agent_tasks(id));
CREATE TABLE agent_task_queue_inbox (id INTEGER PRIMARY KEY);
CREATE TABLE agent_task_recovery_audit (id INTEGER PRIMARY KEY);
CREATE TABLE agent_task_reconciliation_leases (id INTEGER PRIMARY KEY);
CREATE TABLE agent_task_reconciliation_audit (id INTEGER PRIMARY KEY);
CREATE TABLE owner_reconciliation_approvals (id INTEGER PRIMARY KEY);
CREATE TABLE owner_reconciliation_approval_audit (id INTEGER PRIMARY KEY);
CREATE TABLE owner_reconciliation_resolution_commits (id INTEGER PRIMARY KEY);
CREATE TABLE owner_manual_resume_authorizations (id INTEGER PRIMARY KEY);
CREATE TABLE owner_manual_resume_authorization_audit (id INTEGER PRIMARY KEY);
INSERT INTO d1_migrations(name) VALUES
  ${migrations};
INSERT INTO agent_tasks(id, status, recovery_state, lease_token, lease_expires_at, lease_generation)
  VALUES (1, 'completed', 'ready', NULL, NULL, 1);
INSERT INTO agent_tasks(id, status, recovery_state, lease_token, lease_expires_at, lease_generation)
  VALUES (2, 'processing', 'legacy', ${reclaimLegacy ? "'legacy-token-123456'" : "NULL"}, ${reclaimLegacy ? "'2026-12-26T10:00:00.000Z'" : "NULL"}, 0);
${extraTask ? "INSERT INTO agent_tasks(id, status, recovery_state, lease_token, lease_expires_at, lease_generation) VALUES (3, 'completed', 'ready', NULL, NULL, 1);" : ""}
INSERT INTO agent_task_events(event_id, task_id) VALUES ('event-created-00000001', 1);
INSERT INTO agent_task_outbox(event_id, task_id) VALUES ('event-created-00000001', 1);
INSERT INTO agent_task_effects(id, task_id) VALUES (1, 1);
INSERT INTO agent_task_effect_events(event_id, effect_id, task_id) VALUES ('effect-event-000000000001', 1, 1);
`;
}

function metadata(overrides = {}) {
  return {
    schemaVersion: "1.0.0", rehearsalId: "vcs-independent-restore-fixture-01",
    environment: "non-production", sourceDatabase: { ...sourceDatabase }, targetDatabase: { ...targetDatabase },
    targetPreflight: {
      databaseName: targetDatabase.name, databaseId: targetDatabase.id,
      identityAssurance: "wrangler_info_verified", observedAt: "2026-12-26T09:55:00.000Z",
      readOnly: true, userTableCount: 0,
      query: "SELECT COUNT(*) AS user_table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
    },
    restore: {
      completed: true, method: "wrangler_d1_execute_remote_sql_file",
      sourceDatabaseId: sourceDatabase.id, targetDatabaseId: targetDatabase.id,
      targetDatabaseName: targetDatabase.name, queriesProcessed: 25,
      rowsRead: 120, rowsWritten: 118, bookmarkBefore: "00000001-00000000-0000514c",
      bookmarkAfter: "00000008-00000006-0000514d",
      startedAt: "2026-12-26T10:00:00.000Z", completedAt: "2026-12-26T10:01:00.000Z"
    },
    ...overrides
  };
}

function runCollector({ sourceSql = sqlFixture(), targetSql = sourceSql, metadataValue = metadata() } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-independent-restore-collector-"));
  const sourcePath = path.join(directory, "source-export.sql");
  const targetPath = path.join(directory, "target-export.sql");
  const metadataPath = path.join(directory, "metadata.json");
  const evidencePath = path.join(directory, "evidence.json");
  fs.writeFileSync(sourcePath, sourceSql);
  fs.writeFileSync(targetPath, targetSql);
  fs.writeFileSync(metadataPath, JSON.stringify(metadataValue));
  const result = spawnSync(process.execPath, [
    collectorPath, "--source-export", sourcePath, "--target-export", targetPath,
    "--metadata", metadataPath, "--output", evidencePath
  ], { encoding: "utf8" });
  const evidence = fs.existsSync(evidencePath) ? JSON.parse(fs.readFileSync(evidencePath, "utf8")) : null;
  return { directory, result, evidence, evidencePath };
}

test("collects complete migration ledger, schema, table counts, integrity and invariant evidence accepted by the structural gate", () => {
  const run = runCollector();
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.evidence.scope, "independent_database_full_durable_task_restore");
    assert.equal(run.evidence.profile, "durable-task");
    assert.equal(run.evidence.comparison.schemaMatched, true);
    assert.equal(run.evidence.targetArtifact.sha256, run.evidence.comparison.targetExportSha256);
    assert.equal(run.evidence.targetPreflight.identityAssurance, "wrangler_info_verified");
    assert.equal(run.evidence.targetPreflight.querySha256, "4185e597216464b7a2b1967d6283f8050bd487f55765baebac99550da62bdd1b");
    assert.ok(run.evidence.targetArtifact.sizeBytes > 0);
    assert.ok(run.evidence.metadataArtifact.sha256);
    assert.equal(run.evidence.comparison.sourceIntegrityCheck, "ok");
    assert.equal(run.evidence.comparison.targetIntegrityCheck, "ok");
    assert.equal(run.evidence.comparison.sourceForeignKeyViolationCount, 0);
    assert.equal(run.evidence.comparison.targetForeignKeyViolationCount, 0);
    assert.deepEqual(run.evidence.comparison.sourceInvariantCounts, run.evidence.comparison.targetInvariantCounts);
    assert.equal(run.evidence.verification.checkedInvariantCount, 4);
    assert.deepEqual(run.evidence.comparison.sourceMigrationLedger, REQUIRED_MIGRATIONS);
    assert.equal(run.evidence.comparison.sourceTableCounts.agent_tasks, 2);
    assert.equal(run.evidence.comparison.targetTableCounts.agent_tasks, 2);
    const validation = spawnSync(process.execPath, [
      validatorPath, "--input", run.evidencePath, "--output", path.join(run.directory, "validation.json")
    ], { encoding: "utf8" });
    assert.equal(validation.status, 0, validation.stderr);
    const report = JSON.parse(fs.readFileSync(path.join(run.directory, "validation.json"), "utf8"));
    assert.equal(report.validation.status, "passed");
    assert.equal(report.assurance, "structural_consistency_only");
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a source and target export with different required-table row counts", () => {
  const run = runCollector({ targetSql: sqlFixture({ extraTask: true }) });
  try {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /table_count_comparison_failed/);
    assert.equal(run.evidence, null);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a target-only legacy processing invariant violation", () => {
  const run = runCollector({ targetSql: sqlFixture({ reclaimLegacy: true }) });
  try {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /read_only_invariant_failed/);
    assert.equal(run.evidence, null);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects matching source and target exports when either omits a required migration", () => {
  const incomplete = sqlFixture({ missingMigration: REQUIRED_MIGRATIONS.at(-1) });
  const run = runCollector({ sourceSql: incomplete, targetSql: incomplete });
  try {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /migration_ledger_incomplete/);
    assert.equal(run.evidence, null);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects identical source and target database identity metadata", () => {
  const run = runCollector({ metadataValue: metadata({ targetDatabase: { ...sourceDatabase } }) });
  try {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /independent_target_required/);
    assert.equal(run.evidence, null);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects restore metadata bound to a different target database", () => {
  const restore = { ...metadata().restore, targetDatabaseId: sourceDatabase.id, targetDatabaseName: sourceDatabase.name };
  const run = runCollector({ metadataValue: metadata({ restore }) });
  try {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /restore_metadata_invalid/);
    assert.equal(run.evidence, null);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects remote restore metadata without distinct bookmarks", () => {
  const restore = { ...metadata().restore, bookmarkAfter: metadata().restore.bookmarkBefore };
  const run = runCollector({ metadataValue: metadata({ restore }) });
  try {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /restore_metadata_invalid/);
    assert.equal(run.evidence, null);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target preflight metadata with a non-canonical query", () => {
  const targetPreflight = { ...metadata().targetPreflight, query: "SELECT 1" };
  const run = runCollector({ metadataValue: metadata({ targetPreflight }) });
  try { assert.equal(run.result.status, 1); assert.match(run.result.stderr, /target_preflight_invalid/); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a target preflight older than 15 minutes at restore start", () => {
  const targetPreflight = { ...metadata().targetPreflight, observedAt: "2026-12-26T09:00:00.000Z" };
  const run = runCollector({ metadataValue: metadata({ targetPreflight }) });
  try { assert.equal(run.result.status, 1); assert.match(run.result.stderr, /restore_metadata_invalid/); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a restore completion timestamp earlier than its start", () => {
  const restore = { ...metadata().restore, completedAt: "2026-12-26T09:59:00.000Z" };
  const run = runCollector({ metadataValue: metadata({ restore }) });
  try { assert.equal(run.result.status, 1); assert.match(run.result.stderr, /restore_metadata_invalid/); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
