import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_EVIDENCE_BYTES = 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;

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

function validateEvidence(evidence) {
  if (!isRecord(evidence) || evidence.schemaVersion !== "1.0.0") return "invalid_evidence_schema";
  if (typeof evidence.rehearsalId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,127}$/.test(evidence.rehearsalId)) return "invalid_rehearsal_id";
  if (evidence.environment !== "non-production") return "non_production_only";
  if (evidence.scope !== "same_database_table_recreation") return "unsupported_rehearsal_scope";
  const source = evidence.sourceDatabase;
  const target = evidence.targetDatabase;
  if (!isRecord(source) || !isRecord(target)) return "invalid_database_identity";
  for (const database of [source, target]) {
    if (typeof database.name !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(database.name)) return "invalid_database_identity";
    if (typeof database.id !== "string" || !UUID_PATTERN.test(database.id)) return "invalid_database_identity";
    if (typeof database.region !== "string" || database.region.length < 2 || database.region.length > 64) return "invalid_database_identity";
    if (database.identityAssurance !== "wrangler_info_verified") return "database_identity_not_verified";
  }
  if (source.id !== target.id || source.name !== target.name || source.region !== target.region) return "same_database_scope_mismatch";
  const artifact = evidence.artifact;
  if (!isRecord(artifact) || typeof artifact.sha256 !== "string" || !SHA256_PATTERN.test(artifact.sha256) ||
      !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 1 ||
      artifact.exportMethod !== "wrangler_d1_export_remote") return "invalid_backup_artifact";
  const restore = evidence.restore;
  if (!isRecord(restore) || restore.completed !== true ||
      restore.method !== "wrangler_d1_execute_remote_sql_file" ||
      !Number.isSafeInteger(restore.queriesProcessed) || restore.queriesProcessed < 1 ||
      !Number.isSafeInteger(restore.rowsRead) || restore.rowsRead < 0 ||
      !Number.isSafeInteger(restore.rowsWritten) || restore.rowsWritten < 1 ||
      typeof restore.bookmarkBefore !== "string" || restore.bookmarkBefore.length < 16 ||
      typeof restore.bookmarkAfter !== "string" || restore.bookmarkAfter.length < 16 ||
      restore.bookmarkBefore === restore.bookmarkAfter) return "invalid_restore_execution";
  const verification = evidence.verification;
  if (!isRecord(verification) || verification.readbackCompleted !== true ||
      verification.rowsMatched !== true ||
      !Number.isSafeInteger(verification.expectedRowCount) || verification.expectedRowCount < 1 ||
      !Number.isSafeInteger(verification.actualRowCount) ||
      verification.actualRowCount !== verification.expectedRowCount) return "readback_verification_failed";
  if (!Array.isArray(evidence.limitations) || evidence.limitations.length < 1 ||
      evidence.limitations.some(item => typeof item !== "string" || item.length < 8 || item.length > 500)) return "limitations_required";
  return null;
}

function main() {
  let args;
  try {
    args = parseArguments(process.argv.slice(2));
  } catch (error) {
    process.stderr.write("D1 restore evidence arguments rejected: " + String(error.message || "invalid_arguments") + "\n");
    process.exitCode = 2;
    return;
  }
  let evidence;
  let errorCode = null;
  try {
    const stat = fs.statSync(args.inputPath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_EVIDENCE_BYTES) errorCode = "invalid_evidence_size";
    else {
      try {
        evidence = JSON.parse(fs.readFileSync(args.inputPath, "utf8"));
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
    validationType: "non-production-d1-restore-rehearsal-evidence",
    rehearsalId: typeof evidence?.rehearsalId === "string" ? evidence.rehearsalId : null,
    validation: { status: errorCode ? "failed" : "passed", errorCode, validatedAt: new Date().toISOString() },
    assurance: "structural_consistency_only",
    limitations: [
      "This validator checks a caller-supplied evidence record; it does not authenticate Cloudflare operations or prove that recorded commands were executed.",
      "A same-database table recreation rehearsal is not a separate-database disaster-recovery restore.",
      "A synthetic probe rehearsal does not validate the complete VCS durable-task schema or Production recovery readiness."
    ]
  };
  try {
    fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
    fs.writeFileSync(args.outputPath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    process.stderr.write("D1 restore evidence report could not be written: " + String(error.message || "report_write_failed") + "\n");
    process.exitCode = 2;
    return;
  }
  process.stdout.write(JSON.stringify({ status: report.validation.status, reportPath: args.outputPath, rehearsalId: report.rehearsalId, errorCode }) + "\n");
  if (errorCode) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
export { validateEvidence };
