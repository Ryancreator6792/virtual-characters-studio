import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { EMPTY_TARGET_QUERY } from "./validate-d1-independent-target-preflight.mjs";

const MAX_METADATA_BYTES = 64 * 1024;
const MAX_PREFLIGHT_AGE_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATABASE_NAME = /^[A-Za-z0-9._-]{1,128}$/;
const PRODUCTION_NAME = /(^|[-_.])(prod|production)([-_.]|$)/i;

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

function validateDatabase(database) {
  return database !== null && typeof database === "object" && !Array.isArray(database) &&
    typeof database.name === "string" && DATABASE_NAME.test(database.name) &&
    typeof database.id === "string" && UUID.test(database.id) &&
    typeof database.region === "string" && database.region.length >= 2 && database.region.length <= 64 &&
    database.identityAssurance === "wrangler_info_verified" &&
    !PRODUCTION_NAME.test(database.name);
}

function validateTargetPreflight(metadata, target, now) {
  const preflight = metadata.targetPreflight;
  if (!preflight || typeof preflight !== "object" || Array.isArray(preflight) ||
      preflight.databaseId !== target.id || preflight.databaseName !== target.name ||
      preflight.identityAssurance !== "wrangler_info_verified") {
    throw new Error("preflight_target_identity_mismatch");
  }
  if (preflight.readOnly !== true || preflight.userTableCount !== 0) {
    throw new Error("target_not_verified_empty");
  }
  if (preflight.query !== EMPTY_TARGET_QUERY) throw new Error("preflight_query_mismatch");
  if (typeof preflight.observedAt !== "string" ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(preflight.observedAt)) {
    throw new Error("preflight_timestamp_invalid");
  }
  const observedAtMs = Date.parse(preflight.observedAt);
  if (!Number.isFinite(observedAtMs) || observedAtMs > now) throw new Error("preflight_timestamp_invalid");
  if (now - observedAtMs > MAX_PREFLIGHT_AGE_MS) throw new Error("preflight_evidence_stale");
  return {
    databaseName: target.name,
    databaseId: target.id,
    observedAt: new Date(observedAtMs).toISOString(),
    expiresAt: new Date(observedAtMs + MAX_PREFLIGHT_AGE_MS).toISOString(),
    maxAgeMs: MAX_PREFLIGHT_AGE_MS,
    readOnly: true,
    userTableCount: 0,
    querySha256: crypto.createHash("sha256").update(EMPTY_TARGET_QUERY).digest("hex")
  };
}

function buildPlan(metadata, now = Date.now()) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) || metadata.schemaVersion !== "1.0.0") {
    throw new Error("metadata_schema_invalid");
  }
  if (metadata.environment !== "non-production") throw new Error("non_production_only");
  if (typeof metadata.rehearsalId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,127}$/.test(metadata.rehearsalId)) {
    throw new Error("rehearsal_id_invalid");
  }
  const source = metadata.sourceDatabase;
  const target = metadata.targetDatabase;
  if (!validateDatabase(source) || !validateDatabase(target)) throw new Error("database_identity_unverified");
  if (source.id === target.id || source.name === target.name) throw new Error("independent_target_required");
  const targetPreflight = validateTargetPreflight(metadata, target, now);

  const artifacts = {
    sourceExport: "./artifacts/source-d1-export.sql",
    targetExport: "./artifacts/target-d1-after-restore.sql"
  };
  return {
    schemaVersion: "1.0.0",
    planType: "nonprod-d1-independent-restore-operator-plan",
    rehearsalId: metadata.rehearsalId,
    environment: "non-production",
    assurance: "operator_preflight_only",
    sourceDatabase: { name: source.name, id: source.id, region: source.region },
    targetDatabase: { name: target.name, id: target.id, region: target.region },
    targetPreflight,
    executionPolicy: {
      executesCommands: false,
      remoteMutationsPerformed: false,
      explicitApprovalRequiredBeforeRemoteExecution: true,
      targetRestoreIsDestructive: true,
      confirmationFlagsIncluded: false,
      preflightMustBeRepeatedImmediatelyBeforeRestore: true
    },
    preconditions: [
      "Confirm the active Wrangler account is the intended VCS Non-Production account.",
      "Run Wrangler D1 identity inspection for both names and compare the returned UUIDs and regions with this plan immediately before execution.",
      "Confirm the target is a disposable, isolated Non-Production database with no data that must be retained.",
      "Repeat the exact read-only target-empty query immediately before restore; stop if the result is not zero or the observation is older than 15 minutes.",
      "Obtain explicit approval naming this exact source and target UUID pair before running any remote command.",
      "Stop if either identity, account, environment, or target isolation check differs."
    ],
    steps: [
      {
        id: "verify-target-empty",
        operation: "remote_read",
        databaseName: target.name,
        command: [
          "npx", "wrangler", "d1", "execute", target.name, "--remote",
          "--command", EMPTY_TARGET_QUERY
        ],
        acceptance: "user_table_count must equal 0; repeat immediately before the restore step"
      },
      {
        id: "export-source",
        operation: "remote_read",
        databaseName: source.name,
        command: ["npx", "wrangler", "d1", "export", source.name, "--remote", "--output", artifacts.sourceExport]
      },
      {
        id: "restore-target",
        operation: "remote_write",
        databaseName: target.name,
        command: ["npx", "wrangler", "d1", "execute", target.name, "--remote", "--file", artifacts.sourceExport]
      },
      {
        id: "export-restored-target",
        operation: "remote_read",
        databaseName: target.name,
        command: ["npx", "wrangler", "d1", "export", target.name, "--remote", "--output", artifacts.targetExport]
      }
    ],
    localValidation: [
      ["node", "scripts/validate-d1-sqlite-export.mjs", "--input", artifacts.sourceExport, "--output", "./artifacts/source-export-validation.json", "--database-name", source.name, "--database-id", source.id, "--environment", "non-production", "--profile", "durable-task"],
      ["node", "scripts/validate-d1-sqlite-export.mjs", "--input", artifacts.targetExport, "--output", "./artifacts/target-export-validation.json", "--database-name", target.name, "--database-id", target.id, "--environment", "non-production", "--profile", "durable-task"]
    ],
    evidenceCollection: [
      "After the separately approved remote restore, record exact Wrangler identity output and restore counters/bookmarks in restore-metadata.json.",
      "Run scripts/collect-d1-independent-restore-evidence.mjs with the source export, fresh target export, and restore metadata.",
      "Run scripts/validate-d1-independent-restore-evidence.mjs against the resulting evidence manifest."
    ],
    limitations: [
      "This planner validates operator-supplied identity and target-preflight metadata; it does not authenticate a Cloudflare account or Wrangler session.",
      "The target-empty observation is freshness-bounded at plan generation but can become stale; repeat the read-only check immediately before restore.",
      "The generated command arrays are instructions only and are never executed by this script.",
      "The target restore command writes the complete source SQL export to the target and must not run without exact-resource approval.",
      "A passing local validation or evidence manifest is not Production disaster-recovery certification."
    ]
  };
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    const stat = fs.statSync(args.metadataPath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_METADATA_BYTES) throw new Error("metadata_size_invalid");
    const metadataBytes = fs.readFileSync(args.metadataPath);
    const plan = buildPlan(JSON.parse(metadataBytes.toString("utf8")));
    plan.metadataArtifact = {
      sha256: crypto.createHash("sha256").update(metadataBytes).digest("hex"),
      sizeBytes: metadataBytes.length
    };
    fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
    fs.writeFileSync(args.outputPath, JSON.stringify(plan, null, 2) + "\n", { flag: "wx" });
    process.stdout.write(JSON.stringify({
      status: "ready_for_operator_review",
      rehearsalId: plan.rehearsalId,
      executesCommands: false,
      remoteMutationsPerformed: false,
      planPath: args.outputPath
    }) + "\n");
  } catch (error) {
    const code = String(error?.message || "plan_generation_failed").replace(/[^a-z0-9_]/gi, "_").slice(0, 80);
    process.stderr.write("Independent D1 restore plan rejected: " + code + "\n");
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { buildPlan, validateDatabase, validateTargetPreflight, MAX_PREFLIGHT_AGE_MS };
