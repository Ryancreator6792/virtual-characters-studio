import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const MAX_EXPORT_BYTES = 128 * 1024 * 1024;
const REQUIRED_TABLES = Object.freeze([
  "d1_migrations",
  "agent_tasks",
  "agent_task_queue_inbox",
  "agent_task_effects",
  "agent_task_effect_events",
  "agent_task_recovery_audit",
  "agent_task_reconciliation_leases",
  "agent_task_reconciliation_audit",
  "owner_reconciliation_approvals",
  "owner_reconciliation_approval_audit",
  "owner_reconciliation_resolution_commits",
  "owner_manual_resume_authorizations",
  "owner_manual_resume_authorization_audit"
]);

function parseArguments(argv) {
  const values = Object.create(null);
  const allowed = new Set(["--input", "--output", "--database-name", "--database-id", "--environment", "--profile"]);
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!allowed.has(key) || values[key]) throw new Error("invalid_arguments");
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error("invalid_arguments");
    values[key] = value;
    index += 1;
  }
  for (const key of ["--input", "--output", "--database-name", "--database-id", "--environment"]) if (!values[key]) throw new Error("missing_arguments");
  const profile = values["--profile"] || "durable-task";
  if (!["durable-task", "backup-restore-probe"].includes(profile)) throw new Error("invalid_profile");
  if (values["--environment"] !== "non-production") throw new Error("non_production_only");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(values["--database-id"])) {
    throw new Error("invalid_database_id");
  }
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(values["--database-name"])) throw new Error("invalid_database_name");
  const inputPath = fs.realpathSync(path.resolve(values["--input"]));
  const outputPath = path.resolve(values["--output"]);
  if (inputPath === outputPath) throw new Error("input_output_collision");
  return {
    inputPath,
    outputPath,
    databaseName: values["--database-name"],
    databaseId: values["--database-id"],
    environment: values["--environment"],
    profile
  };
}

function countRows(database, tableName) {
  return Number(database.prepare('SELECT COUNT(*) AS count FROM "' + tableName + '"').get().count);
}

function validateExport(args) {
  const startedAt = new Date().toISOString();
  const stat = fs.statSync(args.inputPath);
  if (!stat.isFile() || stat.size < 1 || stat.size > MAX_EXPORT_BYTES) throw new Error("invalid_artifact_size");
  const artifact = fs.readFileSync(args.inputPath);
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-export-validation-"));
  const databasePath = path.join(temporaryDirectory, "restored-export.sqlite");
  let database;
  let errorCode = null;
  let integrityCheck = [];
  let foreignKeyViolationCount = 0;
  const requiredTables = args.profile === "durable-task" ? REQUIRED_TABLES : ["vcs_backup_restore_probe"];
  let missingRequiredTables = [...requiredTables];
  let tableCounts = {};
  let migrationLedgerRows = null;

  try {
    database = new DatabaseSync(databasePath);
    database.exec("PRAGMA foreign_keys = OFF;");
    try {
      database.exec(artifact.toString("utf8"));
    } catch {
      errorCode = "restore_sql_invalid";
      try { database.exec("ROLLBACK;"); } catch {}
    }

    try {
      database.exec("PRAGMA foreign_keys = ON;");
      integrityCheck = database.prepare("PRAGMA integrity_check").all().map(row => String(row.integrity_check));
      foreignKeyViolationCount = database.prepare("PRAGMA foreign_key_check").all().length;
      const presentTables = new Set(database.prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
      ).all().map(row => String(row.name)));
      missingRequiredTables = requiredTables.filter(name => !presentTables.has(name));
      for (const tableName of requiredTables) {
        if (presentTables.has(tableName)) tableCounts[tableName] = countRows(database, tableName);
      }
      if (presentTables.has("d1_migrations")) migrationLedgerRows = tableCounts.d1_migrations;
      if (args.profile === "backup-restore-probe" && presentTables.has("vcs_backup_restore_probe")) {
        const columns = database.prepare('PRAGMA table_info("vcs_backup_restore_probe")').all()
          .map(column => [String(column.name), String(column.type).toUpperCase(), Number(column.notnull), Number(column.pk)]);
        const expectedColumns = [
          ["id", "INTEGER", 0, 1],
          ["test_key", "TEXT", 1, 0],
          ["test_value", "TEXT", 1, 0],
          ["created_at", "TEXT", 1, 0]
        ];
        const hasUniqueIndex = database.prepare('PRAGMA index_list("vcs_backup_restore_probe")').all()
          .some(index => Number(index.unique) === 1);
        if (JSON.stringify(columns) !== JSON.stringify(expectedColumns) || !hasUniqueIndex) {
          errorCode = "probe_schema_invalid";
        }
      }
    } catch {
      if (!errorCode) errorCode = "restored_database_validation_failed";
    }
  } finally {
    try { database?.close(); } catch {}
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }

  const passed = !errorCode && integrityCheck.length === 1 && integrityCheck[0] === "ok" &&
    foreignKeyViolationCount === 0 && missingRequiredTables.length === 0;
  return {
    schemaVersion: "1.0.0",
    validationType: "cloudflare-d1-sql-export-local-restore",
    profile: args.profile,
    source: {
      environment: args.environment,
      databaseName: args.databaseName,
      databaseId: args.databaseId,
      identityAssurance: "caller_asserted"
    },
    artifact: {
      fileName: path.basename(args.inputPath),
      sizeBytes: artifact.length,
      sha256: crypto.createHash("sha256").update(artifact).digest("hex")
    },
    validation: {
      status: passed ? "passed" : "failed",
      startedAt,
      completedAt: new Date().toISOString(),
      integrityCheck,
      foreignKeyViolationCount,
      missingRequiredTables,
      tableCounts,
      migrationLedgerRows,
      errorCode
    },
    limitations: [
      "The database name and UUID are caller-supplied metadata and are not authenticated by this local validator.",
      "The SQL export is restored only into a temporary local SQLite database; no Cloudflare D1 resource is accessed or changed.",
      "A successful local restore does not prove that a remote D1 restore or Production disaster-recovery rehearsal succeeded."
    ]
  };
}

function main() {
  let args;
  try {
    args = parseArguments(process.argv.slice(2));
  } catch (error) {
    process.stderr.write("D1 export validation arguments rejected: " + String(error.message || "invalid_arguments") + "\n");
    process.exitCode = 2;
    return;
  }

  let report;
  try {
    report = validateExport(args);
    fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
    fs.writeFileSync(args.outputPath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    process.stderr.write("D1 export validation could not complete: " + String(error.message || "validation_failed") + "\n");
    process.exitCode = 2;
    return;
  }

  process.stdout.write(JSON.stringify({
    status: report.validation.status,
    reportPath: args.outputPath,
    artifactSha256: report.artifact.sha256,
    errorCode: report.validation.errorCode
  }) + "\n");
  if (report.validation.status !== "passed") process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
