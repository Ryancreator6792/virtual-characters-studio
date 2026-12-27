import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EMPTY_TARGET_QUERY } from "./validate-d1-independent-target-preflight.mjs";
import { fileURLToPath } from "node:url";
import { hasCompleteMigrationLedger } from "./d1-required-migration-ledger.mjs";

const MAX_EVIDENCE_BYTES = 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const TARGET_PREFLIGHT_QUERY_SHA256 = crypto.createHash("sha256").update(EMPTY_TARGET_QUERY).digest("hex");
const REQUIRED_INVARIANTS = Object.freeze([
  "legacy_processing_rows_not_reclaimed", "lease_metadata_consistent",
  "effect_event_identity_consistent", "outbox_event_identity_consistent"
]);
const REQUIRED_TABLES = Object.freeze([
  "d1_migrations", "agent_tasks", "agent_task_queue_inbox", "agent_task_effects",
  "agent_task_effect_events", "agent_task_recovery_audit", "agent_task_reconciliation_leases",
  "agent_task_reconciliation_audit", "owner_reconciliation_approvals",
  "owner_reconciliation_approval_audit", "owner_reconciliation_resolution_commits",
  "owner_manual_resume_authorizations", "owner_manual_resume_authorization_audit"
]);

function parseArguments(argv) {
  const values = Object.create(null);
  const allowed = new Set(["--input", "--output"]);
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!allowed.has(key) || values[key]) throw new Error("invalid_arguments");
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error("invalid_arguments");
    values[key] = value;
    index += 1;
  }
  if (!values["--input"] || !values["--output"]) throw new Error("missing_arguments");
  const inputPath = fs.realpathSync(path.resolve(values["--input"]));
  const outputPath = path.resolve(values["--output"]);
  if (inputPath === outputPath) throw new Error("input_output_collision");
  return { inputPath, outputPath };
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateDatabase(database) {
  return isRecord(database) &&
    typeof database.name === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(database.name) &&
    typeof database.id === "string" && UUID_PATTERN.test(database.id) &&
    typeof database.region === "string" && database.region.length >= 2 && database.region.length <= 64 &&
    database.identityAssurance === "wrangler_info_verified";
}

function validateEvidence(evidence) {
  if (!isRecord(evidence) || evidence.schemaVersion !== "1.1.0") return "invalid_evidence_schema";
  if (typeof evidence.rehearsalId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,127}$/.test(evidence.rehearsalId)) return "invalid_rehearsal_id";
  if (evidence.environment !== "non-production") return "non_production_only";
  if (evidence.scope !== "independent_database_full_durable_task_restore") return "unsupported_rehearsal_scope";
  if (evidence.profile !== "durable-task") return "durable_task_profile_required";

  const source = evidence.sourceDatabase;
  const target = evidence.targetDatabase;
  if (!validateDatabase(source) || !validateDatabase(target)) return "invalid_database_identity";
  if (source.id === target.id || source.name === target.name) return "independent_target_required";

  const artifact = evidence.artifact;
  if (!isRecord(artifact) || !SHA256_PATTERN.test(String(artifact.sha256 || "")) ||
      !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 1 ||
      artifact.exportMethod !== "wrangler_d1_export_remote") return "invalid_backup_artifact";

  const targetArtifact = evidence.targetArtifact;
  if (!isRecord(targetArtifact) || !SHA256_PATTERN.test(String(targetArtifact.sha256 || "")) ||
      !Number.isSafeInteger(targetArtifact.sizeBytes) || targetArtifact.sizeBytes < 1 ||
      targetArtifact.exportMethod !== "wrangler_d1_export_remote") return "invalid_target_backup_artifact";

  const metadataArtifact = evidence.metadataArtifact;
  if (!isRecord(metadataArtifact) || !SHA256_PATTERN.test(String(metadataArtifact.sha256 || "")) ||
      !Number.isSafeInteger(metadataArtifact.sizeBytes) || metadataArtifact.sizeBytes < 1) {
    return "invalid_metadata_fingerprint";
  }

  const restore = evidence.restore;
  const preflight = evidence.targetPreflight;
  if (!isRecord(preflight) || preflight.databaseId !== target.id ||
      preflight.databaseName !== target.name ||
      preflight.identityAssurance !== "wrangler_info_verified" ||
      preflight.readOnly !== true || preflight.userTableCount !== 0 ||
      preflight.querySha256 !== TARGET_PREFLIGHT_QUERY_SHA256 ||
      typeof preflight.observedAt !== "string" ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(preflight.observedAt) ||
      !Number.isFinite(Date.parse(preflight.observedAt))) return "invalid_target_preflight";
  if (!isRecord(restore) || restore.sourceDatabaseId !== source.id ||
      restore.targetDatabaseId !== target.id || restore.targetDatabaseName !== target.name ||
      restore.completed !== true ||
      restore.method !== "wrangler_d1_execute_remote_sql_file" ||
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
      Date.parse(restore.startedAt) - Date.parse(preflight.observedAt) > 15 * 60 * 1000) return "invalid_restore_execution";

  const comparison = evidence.comparison;
  if (!isRecord(comparison) || comparison.schemaMatched !== true ||
      !SHA256_PATTERN.test(String(comparison.sourceSchemaSha256 || "")) ||
      !SHA256_PATTERN.test(String(comparison.targetSchemaSha256 || "")) ||
      comparison.sourceSchemaSha256 !== comparison.targetSchemaSha256) return "schema_comparison_failed";
  if (!hasCompleteMigrationLedger(comparison.sourceMigrationLedger) ||
      !hasCompleteMigrationLedger(comparison.targetMigrationLedger) ||
      JSON.stringify(comparison.sourceMigrationLedger) !== JSON.stringify(comparison.targetMigrationLedger)) {
    return "migration_ledger_mismatch";
  }
  const expectedTableCountKeys = [...REQUIRED_TABLES].sort();
  const hasExactTableCountInventory = counts => isRecord(counts) &&
    Object.keys(counts).sort().length === expectedTableCountKeys.length &&
    expectedTableCountKeys.every((tableName, index) =>
      Object.keys(counts).sort()[index] === tableName &&
      Number.isSafeInteger(counts[tableName]) && counts[tableName] >= 0);
  if (!hasExactTableCountInventory(comparison.sourceTableCounts) ||
      !hasExactTableCountInventory(comparison.targetTableCounts)) return "table_count_comparison_failed";
  for (const tableName of REQUIRED_TABLES) {
    if (comparison.sourceTableCounts[tableName] !== comparison.targetTableCounts[tableName]) {
      return "table_count_comparison_failed";
    }
  }
  if (comparison.sourceIntegrityCheck !== "ok" || comparison.targetIntegrityCheck !== "ok" ||
      !Number.isSafeInteger(comparison.sourceForeignKeyViolationCount) || comparison.sourceForeignKeyViolationCount !== 0 ||
      !Number.isSafeInteger(comparison.targetForeignKeyViolationCount) || comparison.targetForeignKeyViolationCount !== 0) {
    return "integrity_check_failed";
  }
  if (!SHA256_PATTERN.test(String(comparison.sourceExportSha256 || "")) ||
      !SHA256_PATTERN.test(String(comparison.targetExportSha256 || "")) ||
      comparison.sourceExportSha256 !== artifact.sha256 ||
      comparison.targetExportSha256 !== targetArtifact.sha256) return "export_artifact_fingerprint_mismatch";

  const sourceInvariantCounts = comparison.sourceInvariantCounts;
  const targetInvariantCounts = comparison.targetInvariantCounts;
  const hasExactZeroInvariantSet = counts => isRecord(counts) &&
    Object.keys(counts).length === REQUIRED_INVARIANTS.length &&
    REQUIRED_INVARIANTS.every(key => Object.hasOwn(counts, key) &&
      Number.isSafeInteger(counts[key]) && counts[key] === 0);
  if (!hasExactZeroInvariantSet(sourceInvariantCounts) || !hasExactZeroInvariantSet(targetInvariantCounts) ||
      REQUIRED_INVARIANTS.some(key => sourceInvariantCounts[key] !== targetInvariantCounts[key])) {
    return "read_only_invariant_evidence_invalid";
  }

  const verification = evidence.verification;
  if (!isRecord(verification) || verification.readOnlyCompleted !== true ||
      verification.selectedInvariantsMatched !== true ||
      verification.checkedInvariantCount !== REQUIRED_INVARIANTS.length) return "read_only_verification_failed";
  if (!Array.isArray(evidence.limitations) || evidence.limitations.length < 1 ||
      evidence.limitations.some(item => typeof item !== "string" || item.length < 8 || item.length > 500)) return "limitations_required";
  return null;
}

function main() {
  let args;
  try {
    args = parseArguments(process.argv.slice(2));
  } catch (error) {
    process.stderr.write("Independent D1 restore evidence arguments rejected: " + String(error.message || "invalid_arguments") + "\n");
    process.exitCode = 2;
    return;
  }

  let evidence;
  let evidenceArtifact = null;
  let errorCode = null;
  try {
    const stat = fs.statSync(args.inputPath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_EVIDENCE_BYTES) errorCode = "invalid_evidence_size";
    else {
      try {
        const evidenceBytes = fs.readFileSync(args.inputPath);
        evidenceArtifact = { sha256: crypto.createHash("sha256").update(evidenceBytes).digest("hex"), sizeBytes: evidenceBytes.length };
        evidence = JSON.parse(evidenceBytes.toString("utf8"));
        errorCode = validateEvidence(evidence);
      } catch {
        errorCode = "invalid_evidence_json";
      }
    }
  } catch {
    errorCode = "evidence_input_unavailable";
  }

  const report = {
    schemaVersion: "1.0.0",
    validationType: "independent-non-production-d1-durable-task-restore-evidence",
    rehearsalId: typeof evidence?.rehearsalId === "string" ? evidence.rehearsalId : null,
    evidenceArtifact,
    validation: { status: errorCode ? "failed" : "passed", errorCode, validatedAt: new Date().toISOString() },
    assurance: "structural_consistency_only",
    limitations: [
      "This validator checks caller-supplied evidence and does not authenticate Cloudflare operations or independently verify database identities.",
      "Matching schema, migration ledger, and aggregate row counts do not prove every business invariant or external side effect was restored correctly.",
      "A passing record is not Production disaster-recovery certification and does not authorize migrations, deployment, or Queue activation."
    ]
  };

  try {
    fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
    fs.writeFileSync(args.outputPath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    process.stderr.write("Independent D1 restore evidence report could not be written: " + String(error.message || "report_write_failed") + "\n");
    process.exitCode = 2;
    return;
  }

  process.stdout.write(JSON.stringify({ status: report.validation.status, reportPath: args.outputPath, rehearsalId: report.rehearsalId, errorCode }) + "\n");
  if (errorCode) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
export { validateEvidence, REQUIRED_TABLES };
