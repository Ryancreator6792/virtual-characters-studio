import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("../scripts/validate-d1-sqlite-export.mjs", import.meta.url));
const databaseId = "123e4567-e89b-42d3-a456-426614174000";
const requiredTables = [
  "d1_migrations", "agent_tasks", "agent_task_queue_inbox", "agent_task_effects",
  "agent_task_effect_events", "agent_task_recovery_audit", "agent_task_reconciliation_leases",
  "agent_task_reconciliation_audit", "owner_reconciliation_approvals",
  "owner_reconciliation_approval_audit", "owner_reconciliation_resolution_commits",
  "owner_manual_resume_authorizations", "owner_manual_resume_authorization_audit"
];

function createSqlExport(options = {}) {
  const statements = [
    "PRAGMA foreign_keys = OFF;",
    "BEGIN TRANSACTION;",
    "CREATE TABLE d1_migrations (name TEXT PRIMARY KEY);",
    "CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY, input_data TEXT);",
    "CREATE TABLE agent_task_queue_inbox (event_id TEXT PRIMARY KEY, task_id INTEGER REFERENCES agent_tasks(id));",
    "CREATE TABLE agent_task_effects (id INTEGER PRIMARY KEY, task_id INTEGER REFERENCES agent_tasks(id));"
  ];
  for (const table of requiredTables) {
    if (["d1_migrations", "agent_tasks", "agent_task_queue_inbox", "agent_task_effects"].includes(table)) continue;
    if (table === options.missingTable) continue;
    statements.push("CREATE TABLE " + table + " (id TEXT);");
  }
  statements.push("INSERT INTO d1_migrations (name) VALUES ('0006_durable_agent_task_recovery.sql');");
  statements.push("INSERT INTO agent_tasks (id, input_data) VALUES (1, 'secret-marker-must-not-appear-in-report');");
  statements.push("INSERT INTO agent_task_queue_inbox (event_id, task_id) VALUES ('inbox-event-00000001', 1);");
  statements.push("INSERT INTO agent_task_effects (id, task_id) VALUES (1, " + (options.foreignKeyViolation ? "999" : "1") + ");");
  statements.push("COMMIT;");
  if (options.invalidSql) statements.push("THIS IS NOT VALID SQL;");
  return statements.join("\n") + "\n";
}

function runValidator(directory, sql, environment = "non-production", profile = "durable-task") {
  const input = path.join(directory, "d1-export.sql");
  const output = path.join(directory, "validation-report.json");
  fs.writeFileSync(input, sql);
  const result = spawnSync(process.execPath, [
    scriptPath,
    "--input", input,
    "--output", output,
    "--database-name", "vcs-durable-task-stage-a1-nonprod",
    "--database-id", databaseId,
    "--environment", environment,
    "--profile", profile
  ], { encoding: "utf8" });
  return { input, output, result, report: fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, "utf8")) : null };
}

test("valid Non-Production D1 SQL export restores locally and emits a privacy-minimized evidence manifest", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-valid-"));
  try {
    const run = runValidator(directory, createSqlExport());
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.report.validation.status, "passed");
    assert.equal(run.report.source.identityAssurance, "caller_asserted");
    assert.equal(run.report.source.environment, "non-production");
    assert.equal(run.report.validation.integrityCheck[0], "ok");
    assert.equal(run.report.validation.foreignKeyViolationCount, 0);
    assert.deepEqual(run.report.validation.missingRequiredTables, []);
    assert.equal(run.report.validation.tableCounts.agent_tasks, 1);
    assert.equal(run.report.validation.tableCounts.agent_task_queue_inbox, 1);
    assert.equal(run.report.validation.tableCounts.agent_task_effects, 1);
    assert.equal(run.report.validation.migrationLedgerRows, 1);
    assert.equal(run.report.artifact.sha256, crypto.createHash("sha256").update(fs.readFileSync(run.input)).digest("hex"));
    assert.ok(!fs.readFileSync(run.output, "utf8").includes("secret-marker-must-not-appear-in-report"));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("D1 export validation fails when the restored database has foreign-key violations", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-fk-"));
  try {
    const run = runValidator(directory, createSqlExport({ foreignKeyViolation: true }));
    assert.equal(run.result.status, 1);
    assert.equal(run.report.validation.status, "failed");
    assert.equal(run.report.validation.foreignKeyViolationCount, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("D1 export validation fails when required durable task tables are missing", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-missing-"));
  try {
    const run = runValidator(directory, createSqlExport({ missingTable: "owner_manual_resume_authorizations" }));
    assert.equal(run.result.status, 1);
    assert.equal(run.report.validation.status, "failed");
    assert.deepEqual(run.report.validation.missingRequiredTables, ["owner_manual_resume_authorizations"]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("invalid SQL exports produce a failed manifest without exposing SQLite error details", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-invalid-"));
  try {
    const run = runValidator(directory, createSqlExport({ invalidSql: true }));
    assert.equal(run.result.status, 1);
    assert.equal(run.report.validation.status, "failed");
    assert.equal(run.report.validation.errorCode, "restore_sql_invalid");
    assert.ok(!fs.readFileSync(run.output, "utf8").includes("secret-marker-must-not-appear-in-report"));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("Production environment metadata is rejected before a validation report is written", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-prod-"));
  try {
    const run = runValidator(directory, createSqlExport(), "production");
    assert.equal(run.result.status, 2);
    assert.equal(run.report, null);
    assert.match(run.result.stderr, /non_production_only/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function createProbeSql(options = {}) {
  const unique = options.withoutUnique ? "" : " UNIQUE";
  return [
    "CREATE TABLE vcs_backup_restore_probe (",
    "  id INTEGER PRIMARY KEY,",
    "  test_key TEXT NOT NULL" + unique + ",",
    "  test_value TEXT NOT NULL,",
    "  created_at TEXT NOT NULL",
    ");",
    "INSERT INTO vcs_backup_restore_probe (id, test_key, test_value, created_at) VALUES",
    "  (1, 'backup-test-001', 'VCS synthetic record alpha', '2026-12-26T00:00:00Z'),",
    "  (2, 'backup-test-002', 'VCS synthetic record beta', '2026-12-26T00:01:00Z');"
  ].join("\\n") + "\\n";
}

test("backup/restore probe profile validates the isolated synthetic probe schema and reports counts only", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-probe-"));
  try {
    const run = runValidator(directory, createProbeSql(), "non-production", "backup-restore-probe");
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.report.validation.status, "passed");
    assert.equal(run.report.profile, "backup-restore-probe");
    assert.deepEqual(run.report.validation.missingRequiredTables, []);
    assert.equal(run.report.validation.integrityCheck[0], "ok");
    assert.equal(run.report.validation.foreignKeyViolationCount, 0);
    assert.equal(run.report.validation.tableCounts.vcs_backup_restore_probe, 2);
    const manifest = fs.readFileSync(run.output, "utf8");
    assert.ok(!manifest.includes("VCS synthetic record alpha"));
    assert.ok(!manifest.includes("backup-test-001"));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("backup/restore probe profile rejects a missing unique test-key constraint", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-probe-invalid-"));
  try {
    const run = runValidator(directory, createProbeSql({ withoutUnique: true }), "non-production", "backup-restore-probe");
    assert.equal(run.result.status, 1);
    assert.equal(run.report.validation.status, "failed");
    assert.equal(run.report.validation.errorCode, "probe_schema_invalid");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
