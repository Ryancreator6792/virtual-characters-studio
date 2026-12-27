import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const MAX_METADATA_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATABASE_NAME = /^[A-Za-z0-9._-]{1,128}$/;
const PRODUCTION_NAME = /(^|[-_.])(prod|production)([-_.]|$)/i;
const EMPTY_TARGET_QUERY = "SELECT COUNT(*) AS user_table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateDatabase(database) {
  return isRecord(database) &&
    typeof database.name === "string" && DATABASE_NAME.test(database.name) &&
    !PRODUCTION_NAME.test(database.name) &&
    typeof database.id === "string" && UUID.test(database.id) &&
    typeof database.region === "string" && database.region.length >= 2 && database.region.length <= 64 &&
    database.identityAssurance === "wrangler_info_verified";
}

function validatePreflight(metadata) {
  if (!isRecord(metadata) || metadata.schemaVersion !== "1.0.0") throw new Error("metadata_schema_invalid");
  if (metadata.environment !== "non-production") throw new Error("non_production_only");
  if (typeof metadata.rehearsalId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,127}$/.test(metadata.rehearsalId)) {
    throw new Error("rehearsal_id_invalid");
  }
  const source = metadata.sourceDatabase;
  const target = metadata.targetDatabase;
  if (!validateDatabase(source) || !validateDatabase(target)) throw new Error("database_identity_unverified");
  if (source.id === target.id || source.name === target.name) throw new Error("independent_target_required");

  const preflight = metadata.targetPreflight;
  if (!isRecord(preflight) ||
      preflight.databaseId !== target.id ||
      preflight.databaseName !== target.name ||
      preflight.identityAssurance !== "wrangler_info_verified") {
    throw new Error("preflight_target_identity_mismatch");
  }
  if (preflight.readOnly !== true || preflight.userTableCount !== 0) {
    throw new Error("target_not_verified_empty");
  }
  if (preflight.query !== EMPTY_TARGET_QUERY) throw new Error("preflight_query_mismatch");
  if (typeof preflight.observedAt !== "string" ||
      !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?(?:Z|[+-]\\d{2}:\\d{2})$/.test(preflight.observedAt) ||
      !Number.isFinite(Date.parse(preflight.observedAt))) {
    throw new Error("preflight_timestamp_invalid");
  }
  return { source, target, preflight };
}

function parseArgs(argv) {
  const values = Object.create(null);
  const allowed = new Set(["--metadata", "--output"]);
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!allowed.has(key) || Object.hasOwn(values, key)) throw new Error("invalid_arguments");
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error("invalid_arguments");
    values[key] = value;
    index += 1;
  }
  if (!values["--metadata"] || !values["--output"]) throw new Error("missing_arguments");
  const metadataPath = fs.realpathSync(path.resolve(values["--metadata"]));
  const outputPath = path.resolve(values["--output"]);
  if (metadataPath === outputPath) throw new Error("input_output_collision");
  return { metadataPath, outputPath };
}

function main() {
  try {
    const args = parseArgs(process.argv.slice(2));
    const stat = fs.statSync(args.metadataPath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_METADATA_BYTES) throw new Error("metadata_size_invalid");
    const bytes = fs.readFileSync(args.metadataPath);
    const metadata = JSON.parse(bytes.toString("utf8"));
    const { source, target, preflight } = validatePreflight(metadata);
    const report = {
      schemaVersion: "1.0.0",
      validationType: "nonprod-d1-independent-target-empty-preflight",
      rehearsalId: metadata.rehearsalId,
      environment: "non-production",
      assurance: "operator_supplied_read_only_preflight",
      sourceDatabase: { name: source.name, id: source.id, region: source.region },
      targetDatabase: { name: target.name, id: target.id, region: target.region },
      targetPreflight: {
        databaseName: preflight.databaseName,
        databaseId: preflight.databaseId,
        observedAt: preflight.observedAt,
        readOnly: true,
        userTableCount: 0,
        querySha256: crypto.createHash("sha256").update(EMPTY_TARGET_QUERY).digest("hex")
      },
      metadataArtifact: {
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        sizeBytes: bytes.length
      },
      executionPolicy: {
        executesCommands: false,
        remoteMutationsPerformed: false,
        restoreAuthorized: false,
        explicitApprovalRequiredForRemoteRestore: true
      },
      limitations: [
        "This local validator checks operator-supplied preflight metadata and does not authenticate Cloudflare or Wrangler output.",
        "The empty-target observation can become stale; repeat the read-only check immediately before any separately approved restore.",
        "A passing preflight report does not authorize a remote restore or certify Production disaster recovery."
      ]
    };
    fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
    fs.writeFileSync(args.outputPath, JSON.stringify(report, null, 2) + "\\n", { flag: "wx" });
    process.stdout.write(JSON.stringify({ status: "passed", rehearsalId: report.rehearsalId, executesCommands: false, reportPath: args.outputPath }) + "\\n");
  } catch (error) {
    const code = String(error?.message || "preflight_validation_failed").replace(/[^a-z0-9_]/gi, "_").slice(0, 80);
    process.stderr.write("Independent D1 target preflight rejected: " + code + "\\n");
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { EMPTY_TARGET_QUERY, validatePreflight };
