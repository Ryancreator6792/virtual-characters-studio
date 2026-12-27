import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { EMPTY_TARGET_QUERY } from "./validate-d1-independent-target-preflight.mjs";
import { validateEvidence } from "./validate-d1-independent-restore-evidence.mjs";

const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_SQL_BYTES = 128 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;
const PACKAGE_ARTIFACT_KEYS = Object.freeze(["metadata", "plan", "preflightReport", "sourceExport", "targetExport", "evidence", "evidenceValidation"]);
const SAFE_ARTIFACT_BASENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;
const INPUTS = Object.freeze([
  ["--metadata", "metadata"],
  ["--plan", "plan"],
  ["--preflight-report", "preflightReport"],
  ["--source-export", "sourceExport"],
  ["--target-export", "targetExport"],
  ["--evidence", "evidence"],
  ["--evidence-validation", "evidenceValidation"]
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function digest(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function parseArgs(argv) {
  const values = Object.create(null);
  const allowed = new Set([...INPUTS.map(([flag]) => flag), "--output"]);
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (!allowed.has(flag) || Object.hasOwn(values, flag)) throw new Error("invalid_arguments");
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error("invalid_arguments");
    values[flag] = value;
    index += 1;
  }
  if ([...allowed].some(flag => !values[flag])) throw new Error("missing_arguments");
  const paths = Object.fromEntries(INPUTS.map(([flag, key]) => [key, fs.realpathSync(path.resolve(values[flag]))]));
  const outputPath = path.resolve(values["--output"]);
  if (new Set(Object.values(paths)).size !== INPUTS.length || Object.values(paths).includes(outputPath)) {
    throw new Error("input_output_collision");
  }
  return { paths, outputPath };
}

function readFile(filePath, maxBytes) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw new Error("input_size_invalid");
  return fs.readFileSync(filePath);
}

function validateDatabase(database) {
  return isRecord(database) && typeof database.name === "string" &&
    /^[A-Za-z0-9._-]{1,128}$/.test(database.name) &&
    typeof database.id === "string" && UUID.test(database.id) &&
    typeof database.region === "string" && database.region.length >= 2 &&
    database.region.length <= 64 && database.identityAssurance === "wrangler_info_verified";
}

function requireDigest(value) {
  return typeof value === "string" && SHA256.test(value);
}

function computePackageFingerprint(artifacts) {
  if (!isRecord(artifacts)) throw new Error("artifact_inventory_invalid");
  const keys = Object.keys(artifacts).sort();
  const expectedKeys = [...PACKAGE_ARTIFACT_KEYS].sort();
  if (keys.length !== expectedKeys.length ||
      expectedKeys.some((key, index) => keys[index] !== key)) {
    throw new Error("artifact_inventory_invalid");
  }
  const fileNames = new Set();
  const inventory = expectedKeys.map(key => {
    const artifact = artifacts[key];
    if (!isRecord(artifact) || !requireDigest(artifact.sha256) ||
        !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 1 ||
        typeof artifact.fileName !== "string" || !SAFE_ARTIFACT_BASENAME.test(artifact.fileName) ||
        fileNames.has(artifact.fileName)) {
      throw new Error("artifact_inventory_invalid");
    }
    fileNames.add(artifact.fileName);
    return [key, artifact.fileName, artifact.sha256.toLowerCase(), artifact.sizeBytes];
  });
  return digest(Buffer.from(JSON.stringify(inventory), "utf8"));
}

function validatePackage(input) {
  const { metadata, plan, preflightReport, evidence, evidenceValidation, artifacts } = input;
  if (!isRecord(plan) || !isRecord(preflightReport) || !isRecord(evidence) ||
      !isRecord(evidenceValidation) || !isRecord(artifacts)) throw new Error("package_components_invalid");
  if (!isRecord(metadata) || metadata.schemaVersion !== "1.0.0" ||
      metadata.environment !== "non-production" ||
      typeof metadata.rehearsalId !== "string" ||
      !/^[a-z0-9][a-z0-9._-]{2,127}$/.test(metadata.rehearsalId)) {
    throw new Error("metadata_invalid");
  }
  const source = metadata.sourceDatabase;
  const target = metadata.targetDatabase;
  if (!validateDatabase(source) || !validateDatabase(target) ||
      source.id === target.id || source.name === target.name) throw new Error("database_identity_invalid");
  const metadataPreflight = metadata.targetPreflight;
  if (!isRecord(metadataPreflight) || metadataPreflight.databaseId !== target.id ||
      metadataPreflight.databaseName !== target.name ||
      metadataPreflight.identityAssurance !== "wrangler_info_verified" ||
      metadataPreflight.readOnly !== true || metadataPreflight.userTableCount !== 0 ||
      metadataPreflight.query !== EMPTY_TARGET_QUERY ||
      typeof metadataPreflight.observedAt !== "string" ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(metadataPreflight.observedAt) ||
      !Number.isFinite(Date.parse(metadataPreflight.observedAt))) {
    throw new Error("metadata_preflight_mismatch");
  }

  const metadataArtifact = artifacts.metadata;
  if (!isRecord(metadataArtifact) || !requireDigest(metadataArtifact.sha256) ||
      metadataArtifact.sha256 !== plan.metadataArtifact?.sha256 ||
      metadataArtifact.sha256 !== preflightReport.metadataArtifact?.sha256 ||
      metadataArtifact.sha256 !== evidence.metadataArtifact?.sha256 ||
      !Number.isSafeInteger(metadataArtifact.sizeBytes) || metadataArtifact.sizeBytes < 1 ||
      metadataArtifact.sizeBytes !== plan.metadataArtifact?.sizeBytes ||
      metadataArtifact.sizeBytes !== preflightReport.metadataArtifact?.sizeBytes ||
      metadataArtifact.sizeBytes !== evidence.metadataArtifact?.sizeBytes) {
    throw new Error("metadata_fingerprint_mismatch");
  }

  if (!isRecord(plan) || plan.planType !== "nonprod-d1-independent-restore-operator-plan" ||
      plan.schemaVersion !== "1.0.0" || plan.rehearsalId !== metadata.rehearsalId ||
      plan.environment !== "non-production" || plan.assurance !== "operator_preflight_only" ||
      plan.executionPolicy?.executesCommands !== false ||
      plan.executionPolicy?.remoteMutationsPerformed !== false ||
      plan.executionPolicy?.explicitApprovalRequiredBeforeRemoteExecution !== true ||
      plan.executionPolicy?.targetRestoreIsDestructive !== true ||
      plan.sourceDatabase?.id !== source.id || plan.sourceDatabase?.name !== source.name || plan.sourceDatabase?.region !== source.region ||
      plan.targetDatabase?.id !== target.id || plan.targetDatabase?.name !== target.name || plan.targetDatabase?.region !== target.region ||
      plan.targetPreflight?.databaseId !== target.id ||
      plan.targetPreflight?.databaseName !== target.name ||
      plan.targetPreflight?.readOnly !== true || plan.targetPreflight?.userTableCount !== 0 ||
      plan.targetPreflight?.querySha256 !== preflightReport.targetPreflight?.querySha256 ||
      plan.targetPreflight?.querySha256 !== digest(Buffer.from(metadataPreflight.query, "utf8")) ||
      Date.parse(metadataPreflight.observedAt) !== Date.parse(plan.targetPreflight?.observedAt) ||
      Date.parse(plan.targetPreflight?.observedAt) !== Date.parse(preflightReport.targetPreflight?.observedAt)) {
    throw new Error("operator_plan_mismatch");
  }

  if (!isRecord(preflightReport) ||
      preflightReport.validationType !== "nonprod-d1-independent-target-empty-preflight" ||
      preflightReport.schemaVersion !== "1.0.0" ||
      preflightReport.rehearsalId !== metadata.rehearsalId ||
      preflightReport.environment !== "non-production" ||
      preflightReport.executionPolicy?.executesCommands !== false ||
      preflightReport.executionPolicy?.remoteMutationsPerformed !== false ||
      preflightReport.executionPolicy?.restoreAuthorized !== false ||
      preflightReport.executionPolicy?.explicitApprovalRequiredForRemoteRestore !== true ||
      preflightReport.targetDatabase?.id !== target.id ||
      preflightReport.targetDatabase?.name !== target.name ||
      preflightReport.targetDatabase?.region !== target.region ||
      preflightReport.sourceDatabase?.id !== source.id ||
      preflightReport.sourceDatabase?.name !== source.name ||
      preflightReport.sourceDatabase?.region !== source.region ||
      preflightReport.targetPreflight?.databaseId !== target.id ||
      preflightReport.targetPreflight?.databaseName !== target.name ||
      preflightReport.targetPreflight?.readOnly !== true ||
      preflightReport.targetPreflight?.userTableCount !== 0 ||
      !requireDigest(preflightReport.targetPreflight?.querySha256)) {
    throw new Error("preflight_report_mismatch");
  }

  if (!isRecord(evidence) || evidence.schemaVersion !== "1.1.0" ||
      evidence.rehearsalId !== metadata.rehearsalId ||
      evidence.environment !== "non-production" ||
      evidence.scope !== "independent_database_full_durable_task_restore" ||
      evidence.profile !== "durable-task" ||
      evidence.sourceDatabase?.id !== source.id ||
      evidence.sourceDatabase?.name !== source.name ||
      evidence.sourceDatabase?.region !== source.region ||
      evidence.targetDatabase?.id !== target.id ||
      evidence.targetDatabase?.name !== target.name ||
      evidence.targetDatabase?.region !== target.region ||
      evidence.targetPreflight?.databaseId !== target.id ||
      evidence.targetPreflight?.databaseName !== target.name ||
      evidence.targetPreflight?.identityAssurance !== "wrangler_info_verified" ||
      evidence.targetPreflight?.readOnly !== true ||
      evidence.targetPreflight?.userTableCount !== 0 ||
      evidence.targetPreflight?.querySha256 !== preflightReport.targetPreflight.querySha256 ||
      evidence.targetPreflight?.querySha256 !== digest(Buffer.from(metadataPreflight.query, "utf8")) ||
      Date.parse(evidence.targetPreflight?.observedAt) !== Date.parse(metadataPreflight.observedAt) ||
      Date.parse(evidence.targetPreflight?.observedAt) !== Date.parse(preflightReport.targetPreflight.observedAt)) {
    throw new Error("restore_evidence_mismatch");
  }

  const restore = evidence.restore;
  if (!isRecord(restore) || restore.sourceDatabaseId !== source.id ||
      restore.targetDatabaseId !== target.id || restore.targetDatabaseName !== target.name ||
      restore.completed !== true || restore.method !== "wrangler_d1_execute_remote_sql_file") {
    throw new Error("restore_identity_mismatch");
  }

  const evidenceError = validateEvidence(evidence);
  if (evidenceError) throw new Error("restore_evidence_" + evidenceError);

  if (!isRecord(evidenceValidation) ||
      evidenceValidation.validationType !== "independent-non-production-d1-durable-task-restore-evidence" ||
      evidenceValidation.rehearsalId !== metadata.rehearsalId ||
      evidenceValidation.validation?.status !== "passed" ||
      evidenceValidation.validation?.errorCode !== null ||
      evidenceValidation.assurance !== "structural_consistency_only" ||
      evidenceValidation.evidenceArtifact?.sha256 !== artifacts.evidence?.sha256 ||
      evidenceValidation.evidenceArtifact?.sizeBytes !== artifacts.evidence?.sizeBytes) {
    throw new Error("evidence_validation_not_passed");
  }

  const expectedArtifactKeys = PACKAGE_ARTIFACT_KEYS;
  const actualArtifactKeys = Object.keys(artifacts).sort();
  if (actualArtifactKeys.length !== expectedArtifactKeys.length ||
      expectedArtifactKeys.some(key => !Object.hasOwn(artifacts, key))) {
    throw new Error("artifact_inventory_invalid");
  }
  const artifactNames = new Set();
  for (const key of expectedArtifactKeys) {
    const artifact = artifacts[key];
    if (!isRecord(artifact) || !requireDigest(artifact.sha256) ||
        !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 1 ||
        typeof artifact.fileName !== "string" ||
        !SAFE_ARTIFACT_BASENAME.test(artifact.fileName) ||
        artifactNames.has(artifact.fileName)) {
      throw new Error("artifact_inventory_invalid");
    }
    artifactNames.add(artifact.fileName);
  }
  if (artifacts.sourceExport.sha256 !== evidence.artifact?.sha256 ||
      artifacts.sourceExport.sizeBytes !== evidence.artifact?.sizeBytes ||
      artifacts.targetExport.sha256 !== evidence.targetArtifact?.sha256 ||
      artifacts.targetExport.sizeBytes !== evidence.targetArtifact?.sizeBytes) {
    throw new Error("export_artifact_mismatch");
  }

  return {
    schemaVersion: "1.0.0",
    packageType: "nonprod-d1-independent-restore-rehearsal-package",
    rehearsalId: metadata.rehearsalId,
    environment: "non-production",
    assurance: "locally_reconciled_operator_supplied_evidence",
    sourceDatabase: { name: source.name, id: source.id, region: source.region },
    targetDatabase: { name: target.name, id: target.id, region: target.region },
    artifactCount: Object.keys(artifacts).length,
    artifacts,
    packageFingerprint: computePackageFingerprint(artifacts),
    packageFingerprintAlgorithm: "sha256-canonical-artifact-inventory-v1",
    verification: {
      metadataFingerprintMatchedAcrossReports: true,
      packageFingerprintRecomputable: true,
      sourceAndTargetIdentitiesMatchedAcrossReports: true,
      preflightBoundToExactTarget: true,
      preflightEvidenceMatchedAcrossReports: true,
      sourceAndTargetExportsBoundToRestoreEvidence: true,
      structuralEvidenceValidationPassed: true,
      remoteOperationsAuthenticated: false
    },
    limitations: [
      "This package reconciles local files and operator-supplied reports; it does not authenticate Cloudflare, Wrangler, or remote command execution.",
      "Artifact fingerprints prove byte-level consistency only when independently recomputed from the retained files; they do not prove who performed an operation.",
      "A passing package is not Production disaster-recovery certification and does not authorize remote reads, writes, migrations, deployment, or Queue activation."
    ]
  };
}

function main() {
  try {
    const { paths, outputPath } = parseArgs(process.argv.slice(2));
    const bytes = Object.create(null);
    const json = Object.create(null);
    for (const [key, filePath] of Object.entries(paths)) {
      const max = key === "sourceExport" || key === "targetExport" ? MAX_SQL_BYTES : MAX_JSON_BYTES;
      bytes[key] = readFile(filePath, max);
      if (!["sourceExport", "targetExport"].includes(key)) json[key] = JSON.parse(bytes[key].toString("utf8"));
    }
    const artifacts = Object.fromEntries(Object.entries(bytes).map(([key, value]) => [
      key, { sha256: digest(value), sizeBytes: value.length, fileName: path.basename(paths[key]) }
    ]));
    const manifest = validatePackage({
      metadata: json.metadata,
      plan: json.plan,
      preflightReport: json.preflightReport,
      sourceExport: bytes.sourceExport,
      targetExport: bytes.targetExport,
      evidence: json.evidence,
      evidenceValidation: json.evidenceValidation,
      artifacts
    });
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    process.stdout.write(JSON.stringify({
      status: "passed",
      rehearsalId: manifest.rehearsalId,
      artifactCount: manifest.artifactCount,
      remoteOperationsAuthenticated: false,
      manifestPath: outputPath
    }) + "\n");
  } catch (error) {
    const code = String(error?.message || "package_validation_failed").replace(/[^a-z0-9_]/gi, "_").slice(0, 80);
    process.stderr.write("Independent D1 restore package rejected: " + code + "\n");
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { validatePackage, digest, computePackageFingerprint };
