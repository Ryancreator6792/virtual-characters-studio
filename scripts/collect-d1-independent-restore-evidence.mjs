import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { REQUIRED_TABLES } from "./validate-d1-independent-restore-evidence.mjs";
import { hasCompleteMigrationLedger } from "./d1-required-migration-ledger.mjs";
import { EMPTY_TARGET_QUERY } from "./validate-d1-independent-target-preflight.mjs";

const MAX_SQL_BYTES = 128 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INVARIANTS = Object.freeze([
  {
    key: "legacy_processing_rows_not_reclaimed",
    sql: "SELECT COUNT(*) AS count FROM agent_tasks WHERE status = 'processing' AND recovery_state = 'legacy' AND (lease_token IS NOT NULL OR lease_expires_at IS NOT NULL OR lease_generation <> 0)"
  },
  {
    key: "lease_metadata_consistent",
    sql: "SELECT COUNT(*) AS count FROM agent_tasks WHERE (lease_token IS NOT NULL AND (lease_expires_at IS NULL OR lease_generation < 1 OR status <> 'processing')) OR (lease_token IS NULL AND lease_expires_at IS NOT NULL)"
  },
  {
    key: "effect_event_identity_consistent",
    sql: "SELECT COUNT(*) AS count FROM agent_task_effect_events e LEFT JOIN agent_task_effects f ON f.id = e.effect_id WHERE f.id IS NULL OR f.task_id <> e.task_id"
  },
  {
    key: "outbox_event_identity_consistent",
    sql: "SELECT COUNT(*) AS count FROM agent_task_outbox o LEFT JOIN agent_task_events e ON e.event_id = o.event_id WHERE e.event_id IS NULL OR e.task_id <> o.task_id"
  }
]);

function parseArgs(argv) {
  const values = Object.create(null);
  const allowed = new Set(["--source-export", "--target-export", "--metadata", "--output"]);
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!allowed.has(key) || values[key]) throw new Error("invalid_arguments");
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) throw new Error("invalid_arguments");
    values[key] = value;
    i += 1;
  }
  if ([...allowed].some(key => !values[key])) throw new Error("missing_arguments");
  const inputs = ["--source-export", "--target-export", "--metadata"].map(key => fs.realpathSync(path.resolve(values[key])));
  const output = path.resolve(values["--output"]);
  if (new Set(inputs).size !== inputs.length || inputs.includes(output)) throw new Error("input_output_collision");
  return { sourcePath: inputs[0], targetPath: inputs[1], metadataPath: inputs[2], outputPath: output };
}

function readBoundedFile(filePath, maxBytes) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw new Error("input_size_invalid");
  return fs.readFileSync(filePath);
}

function validateMetadata(metadata) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) || metadata.schemaVersion !== "1.0.0") throw new Error("metadata_schema_invalid");
  if (metadata.environment !== "non-production") throw new Error("non_production_only");
  if (typeof metadata.rehearsalId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,127}$/.test(metadata.rehearsalId)) throw new Error("rehearsal_id_invalid");
  for (const key of ["sourceDatabase", "targetDatabase"]) {
    const db = metadata[key];
    if (!db || typeof db !== "object" || !/^[A-Za-z0-9._-]{1,128}$/.test(db.name || "") ||
        !UUID.test(db.id || "") || typeof db.region !== "string" || db.region.length < 2 ||
        db.region.length > 64 || db.identityAssurance !== "wrangler_info_verified") {
      throw new Error("database_identity_invalid");
    }
  }
  if (metadata.sourceDatabase.id === metadata.targetDatabase.id || metadata.sourceDatabase.name === metadata.targetDatabase.name) {
    throw new Error("independent_target_required");
  }
  const preflight = metadata.targetPreflight;
  if (!preflight || typeof preflight !== "object" || Array.isArray(preflight) ||
      preflight.databaseId !== metadata.targetDatabase.id ||
      preflight.databaseName !== metadata.targetDatabase.name ||
      preflight.identityAssurance !== "wrangler_info_verified" ||
      preflight.readOnly !== true || preflight.userTableCount !== 0 ||
      preflight.query !== EMPTY_TARGET_QUERY ||
      typeof preflight.observedAt !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(preflight.observedAt) ||
      !Number.isFinite(Date.parse(preflight.observedAt))) {
    throw new Error("target_preflight_invalid");
  }
  const restore = metadata.restore;
  if (!restore || restore.sourceDatabaseId !== metadata.sourceDatabase.id ||
      restore.targetDatabaseId !== metadata.targetDatabase.id ||
      restore.targetDatabaseName !== metadata.targetDatabase.name ||
      restore.completed !== true || restore.method !== "wrangler_d1_execute_remote_sql_file" ||
      !Number.isSafeInteger(restore.queriesProcessed) || restore.queriesProcessed < 1 ||
      !Number.isSafeInteger(restore.rowsRead) || restore.rowsRead < 0 ||
      !Number.isSafeInteger(restore.rowsWritten) || restore.rowsWritten < 1 ||
      typeof restore.bookmarkBefore !== "string" || restore.bookmarkBefore.length < 16 ||
      typeof restore.bookmarkAfter !== "string" || restore.bookmarkAfter.length < 16 ||
      restore.bookmarkBefore === restore.bookmarkAfter ||
      typeof restore.startedAt !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(restore.startedAt) ||
      typeof restore.completedAt !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(restore.completedAt) ||
      !Number.isFinite(Date.parse(restore.startedAt)) || !Number.isFinite(Date.parse(restore.completedAt)) ||
      Date.parse(restore.completedAt) < Date.parse(restore.startedAt) ||
      Date.parse(preflight.observedAt) > Date.parse(restore.startedAt) ||
      Date.parse(restore.startedAt) - Date.parse(preflight.observedAt) > 15 * 60 * 1000) {
    throw new Error("restore_metadata_invalid");
  }
  return metadata;
}

function inspectExport(bytes) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec(bytes.toString("utf8"));
    db.exec("PRAGMA foreign_keys = ON;");

    const tableNames = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name));
    for (const tableName of REQUIRED_TABLES) {
      if (!tableNames.has(tableName)) throw new Error("required_table_missing");
    }

    const schemaRows = db.prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND type IN ('table', 'index', 'trigger', 'view') ORDER BY type, name, tbl_name, sql"
    ).all();
    const schemaSha256 = crypto.createHash("sha256").update(JSON.stringify(schemaRows)).digest("hex");

    const ledger = db.prepare("SELECT name FROM d1_migrations ORDER BY name").all().map(row => row.name);
    if (!hasCompleteMigrationLedger(ledger)) throw new Error("migration_ledger_incomplete");

    const tableCounts = Object.create(null);
    for (const tableName of REQUIRED_TABLES) {
      tableCounts[tableName] = Number(db.prepare('SELECT COUNT(*) AS count FROM "' + tableName + '"').get().count);
    }

    const integrityRows = db.prepare("PRAGMA integrity_check").all();
    const integrityCheck = integrityRows.length === 1 ? String(Object.values(integrityRows[0])[0]) : "failed";
    const foreignKeyViolationCount = db.prepare("PRAGMA foreign_key_check").all().length;

    const invariantCounts = Object.create(null);
    for (const invariant of INVARIANTS) {
      invariantCounts[invariant.key] = Number(db.prepare(invariant.sql).get().count);
    }

    return { schemaSha256, ledger, tableCounts, integrityCheck, foreignKeyViolationCount, invariantCounts };
  } finally {
    db.close();
  }
}

function main() {
  let args;
  let evidence;
  try {
    args = parseArgs(process.argv.slice(2));
    const sourceBytes = readBoundedFile(args.sourcePath, MAX_SQL_BYTES);
    const targetBytes = readBoundedFile(args.targetPath, MAX_SQL_BYTES);
    const metadataBytes = readBoundedFile(args.metadataPath, MAX_METADATA_BYTES);
    const metadata = validateMetadata(JSON.parse(metadataBytes.toString("utf8")));
    const source = inspectExport(sourceBytes);
    const target = inspectExport(targetBytes);

    if (source.schemaSha256 !== target.schemaSha256) throw new Error("schema_comparison_failed");
    if (JSON.stringify(source.ledger) !== JSON.stringify(target.ledger)) throw new Error("migration_ledger_mismatch");
    if (JSON.stringify(source.tableCounts) !== JSON.stringify(target.tableCounts)) throw new Error("table_count_comparison_failed");
    if (source.integrityCheck !== "ok" || target.integrityCheck !== "ok" ||
        source.foreignKeyViolationCount !== 0 || target.foreignKeyViolationCount !== 0) {
      throw new Error("integrity_check_failed");
    }
    for (const invariant of INVARIANTS) {
      if (source.invariantCounts[invariant.key] !== 0 || target.invariantCounts[invariant.key] !== 0 ||
          source.invariantCounts[invariant.key] !== target.invariantCounts[invariant.key]) {
        throw new Error("read_only_invariant_failed");
      }
    }

    evidence = {
      schemaVersion: "1.1.0",
      rehearsalId: metadata.rehearsalId,
      environment: "non-production",
      scope: "independent_database_full_durable_task_restore",
      profile: "durable-task",
      sourceDatabase: metadata.sourceDatabase,
      targetDatabase: metadata.targetDatabase,
      targetPreflight: {
        databaseName: metadata.targetPreflight.databaseName,
        databaseId: metadata.targetPreflight.databaseId,
        identityAssurance: metadata.targetPreflight.identityAssurance,
        observedAt: new Date(Date.parse(metadata.targetPreflight.observedAt)).toISOString(),
        readOnly: true,
        userTableCount: 0,
        querySha256: crypto.createHash("sha256").update(EMPTY_TARGET_QUERY).digest("hex")
      },
      artifact: {
        sha256: crypto.createHash("sha256").update(sourceBytes).digest("hex"),
        sizeBytes: sourceBytes.length,
        exportMethod: "wrangler_d1_export_remote"
      },
      targetArtifact: {
        sha256: crypto.createHash("sha256").update(targetBytes).digest("hex"),
        sizeBytes: targetBytes.length,
        exportMethod: "wrangler_d1_export_remote"
      },
      metadataArtifact: {
        sha256: crypto.createHash("sha256").update(metadataBytes).digest("hex"),
        sizeBytes: metadataBytes.length
      },
      restore: metadata.restore,
      comparison: {
        schemaMatched: true,
        sourceSchemaSha256: source.schemaSha256,
        targetSchemaSha256: target.schemaSha256,
        sourceMigrationLedger: source.ledger,
        targetMigrationLedger: target.ledger,
        sourceTableCounts: source.tableCounts,
        targetTableCounts: target.tableCounts,
        sourceIntegrityCheck: source.integrityCheck,
        targetIntegrityCheck: target.integrityCheck,
        sourceForeignKeyViolationCount: source.foreignKeyViolationCount,
        targetForeignKeyViolationCount: target.foreignKeyViolationCount,
        sourceExportSha256: crypto.createHash("sha256").update(sourceBytes).digest("hex"),
        targetExportSha256: crypto.createHash("sha256").update(targetBytes).digest("hex"),
        sourceInvariantCounts: source.invariantCounts,
        targetInvariantCounts: target.invariantCounts
      },
      verification: {
        readOnlyCompleted: true,
        selectedInvariantsMatched: true,
        checkedInvariantCount: INVARIANTS.length
      },
      limitations: [
        "Database identities and remote restore counters are operator-supplied metadata; this local collector does not authenticate Cloudflare operations.",
        "The collector compares local SQL exports and selected structural invariants; it does not prove every business invariant or external side effect.",
        "A passing evidence record is not Production disaster-recovery certification and does not authorize migrations, deployment, or Queue activation."
      ]
    };

    fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
    fs.writeFileSync(args.outputPath, JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" });
    process.stdout.write(JSON.stringify({
      status: "passed",
      rehearsalId: evidence.rehearsalId,
      checkedInvariantCount: INVARIANTS.length,
      reportPath: args.outputPath
    }) + "\n");
  } catch (error) {
    const code = String(error?.message || "evidence_collection_failed").replace(/[^a-z0-9_]/gi, "_").slice(0, 80);
    process.stderr.write("Independent D1 restore evidence collection failed: " + code + "\n");
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { inspectExport, validateMetadata, INVARIANTS };
