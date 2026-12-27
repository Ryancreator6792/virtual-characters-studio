import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { validatePackage, computePackageFingerprint } from "../scripts/validate-d1-independent-restore-package.mjs";
import { REQUIRED_MIGRATIONS } from "../scripts/d1-required-migration-ledger.mjs";
import { REQUIRED_TABLES } from "../scripts/validate-d1-independent-restore-evidence.mjs";

const source = { name: "vcs-durable-task-source-lab", id: "1732c15a-699c-46c7-bb8b-53955dc4a124", region: "EEUR", identityAssurance: "wrangler_info_verified" };
const target = { name: "vcs-durable-task-restore-target", id: "2732c15a-699c-46c7-bb8b-53955dc4a124", region: "EEUR", identityAssurance: "wrangler_info_verified" };
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const EMPTY_QUERY = "SELECT COUNT(*) AS user_table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'";

function fixture(overrides = {}) {
  const metadataBytes = Buffer.from("operator metadata");
  const sourceBytes = Buffer.from("source sql export");
  const targetBytes = Buffer.from("target sql export");
  const metadataHash = sha(metadataBytes);
  const preflight = { databaseName: target.name, databaseId: target.id, identityAssurance: "wrangler_info_verified", observedAt: "2026-12-27T10:00:00.000Z", readOnly: true, userTableCount: 0, querySha256: sha(EMPTY_QUERY) };
  const metadata = { schemaVersion: "1.0.0", rehearsalId: "vcs-independent-restore-package-01", environment: "non-production", sourceDatabase: source, targetDatabase: target, targetPreflight: { ...preflight, query: EMPTY_QUERY } };
  const plan = {
    schemaVersion: "1.0.0", planType: "nonprod-d1-independent-restore-operator-plan",
    rehearsalId: metadata.rehearsalId, environment: "non-production", assurance: "operator_preflight_only",
    sourceDatabase: source, targetDatabase: target, metadataArtifact: { sha256: metadataHash, sizeBytes: metadataBytes.length },
    targetPreflight: { databaseId: target.id, databaseName: target.name, readOnly: true, userTableCount: 0, querySha256: preflight.querySha256, observedAt: preflight.observedAt },
    executionPolicy: { executesCommands: false, remoteMutationsPerformed: false, explicitApprovalRequiredBeforeRemoteExecution: true, targetRestoreIsDestructive: true }
  };
  const preflightReport = {
    schemaVersion: "1.0.0", validationType: "nonprod-d1-independent-target-empty-preflight",
    rehearsalId: metadata.rehearsalId, environment: "non-production", sourceDatabase: source, targetDatabase: target,
    targetPreflight: { databaseId: target.id, databaseName: target.name, readOnly: true, userTableCount: 0, querySha256: preflight.querySha256, observedAt: preflight.observedAt },
    metadataArtifact: { sha256: metadataHash, sizeBytes: metadataBytes.length },
    executionPolicy: { executesCommands: false, remoteMutationsPerformed: false, restoreAuthorized: false, explicitApprovalRequiredForRemoteRestore: true }
  };
  const evidence = {
    schemaVersion: "1.1.0", rehearsalId: metadata.rehearsalId, environment: "non-production",
    scope: "independent_database_full_durable_task_restore", profile: "durable-task",
    sourceDatabase: source, targetDatabase: target,
    targetPreflight: { ...preflight, observedAt: preflight.observedAt },
    metadataArtifact: { sha256: metadataHash, sizeBytes: metadataBytes.length },
    artifact: { sha256: sha(sourceBytes), sizeBytes: sourceBytes.length, exportMethod: "wrangler_d1_export_remote" },
    targetArtifact: { sha256: sha(targetBytes), sizeBytes: targetBytes.length, exportMethod: "wrangler_d1_export_remote" },
    restore: {
      sourceDatabaseId: source.id, targetDatabaseId: target.id, targetDatabaseName: target.name,
      completed: true, method: "wrangler_d1_execute_remote_sql_file", queriesProcessed: 12,
      rowsRead: 0, rowsWritten: 12, bookmarkBefore: "bookmark-before-restore-001",
      bookmarkAfter: "bookmark-after-restore-002",
      startedAt: "2026-12-27T10:05:00.000Z", completedAt: "2026-12-27T10:06:00.000Z"
    },
    comparison: {
      schemaMatched: true, sourceSchemaSha256: sha("schema"), targetSchemaSha256: sha("schema"),
      sourceMigrationLedger: REQUIRED_MIGRATIONS, targetMigrationLedger: REQUIRED_MIGRATIONS,
      sourceTableCounts: Object.fromEntries(REQUIRED_TABLES.map(name => [name, 0])),
      targetTableCounts: Object.fromEntries(REQUIRED_TABLES.map(name => [name, 0])),
      sourceIntegrityCheck: "ok", targetIntegrityCheck: "ok",
      sourceForeignKeyViolationCount: 0, targetForeignKeyViolationCount: 0,
      sourceExportSha256: sha(sourceBytes), targetExportSha256: sha(targetBytes),
      sourceInvariantCounts: Object.fromEntries(["legacy_processing_rows_not_reclaimed", "lease_metadata_consistent", "effect_event_identity_consistent", "outbox_event_identity_consistent"].map(name => [name, 0])),
      targetInvariantCounts: Object.fromEntries(["legacy_processing_rows_not_reclaimed", "lease_metadata_consistent", "effect_event_identity_consistent", "outbox_event_identity_consistent"].map(name => [name, 0]))
    },
    verification: { readOnlyCompleted: true, selectedInvariantsMatched: true, checkedInvariantCount: 4 },
    limitations: [
      "The local fixture does not authenticate Cloudflare operations.",
      "Structural evidence does not prove every business invariant."
    ]
  };
  const evidenceValidation = {
    validationType: "independent-non-production-d1-durable-task-restore-evidence",
    rehearsalId: metadata.rehearsalId, assurance: "structural_consistency_only",
    evidenceArtifact: { sha256: sha("evidence"), sizeBytes: 8 },
    validation: { status: "passed", errorCode: null }
  };
  const artifacts = {
    metadata: { sha256: metadataHash, sizeBytes: metadataBytes.length, fileName: "metadata.json" },
    plan: { sha256: sha("plan"), sizeBytes: 4, fileName: "plan.json" },
    preflightReport: { sha256: sha("preflight"), sizeBytes: 8, fileName: "preflight.json" },
    sourceExport: { sha256: sha(sourceBytes), sizeBytes: sourceBytes.length, fileName: "source.sql" },
    targetExport: { sha256: sha(targetBytes), sizeBytes: targetBytes.length, fileName: "target.sql" },
    evidence: { sha256: sha("evidence"), sizeBytes: 8, fileName: "evidence.json" },
    evidenceValidation: { sha256: sha("validation"), sizeBytes: 10, fileName: "validation.json" }
  };
  return {
    metadata, plan, preflightReport, evidence, evidenceValidation,
    artifacts, sourceExport: sourceBytes, targetExport: targetBytes,
    ...overrides
  };
}

test("accepts a coherent non-production restore package and records its limits", () => {
  const result = validatePackage(fixture());
  assert.equal(result.assurance, "locally_reconciled_operator_supplied_evidence");
  assert.equal(result.artifactCount, 7);
  assert.equal(result.verification.preflightBoundToExactTarget, true);
  assert.equal(result.verification.structuralEvidenceValidationPassed, true);
  assert.equal(result.verification.remoteOperationsAuthenticated, false);
});

test("emits a deterministic fingerprint for the exact retained artifact inventory", () => {
  const value = fixture();
  const result = validatePackage(value);
  assert.equal(result.packageFingerprintAlgorithm, "sha256-canonical-artifact-inventory-v1");
  assert.equal(result.packageFingerprint, computePackageFingerprint(result.artifacts));
  assert.equal(result.verification.packageFingerprintRecomputable, true);
});

test("canonical package fingerprint is independent of object insertion order", () => {
  const value = fixture().artifacts;
  const reversed = Object.fromEntries(Object.entries(value).reverse());
  assert.equal(computePackageFingerprint(value), computePackageFingerprint(reversed));
});

test("canonical package fingerprint changes when a retained artifact changes", () => {
  const value = fixture().artifacts;
  const changed = structuredClone(value);
  changed.sourceExport.sha256 = "e".repeat(64);
  assert.notEqual(computePackageFingerprint(value), computePackageFingerprint(changed));
});

test("rejects metadata fingerprints that differ between reports", () => {
  const value = fixture();
  value.plan.metadataArtifact.sha256 = "b".repeat(64);
  assert.throws(() => validatePackage(value), /metadata_fingerprint_mismatch/);
});

test("rejects a plan bound to a different target identity", () => {
  const value = fixture();
  value.plan.targetDatabase = { ...target, id: source.id };
  assert.throws(() => validatePackage(value), /operator_plan_mismatch/);
});

test("rejects a preflight report that does not prove a read-only empty target", () => {
  const value = fixture();
  value.preflightReport.targetPreflight.userTableCount = 1;
  assert.throws(() => validatePackage(value), /preflight_report_mismatch/);
});

test("rejects restore evidence with a different target preflight query fingerprint", () => {
  const value = fixture();
  value.evidence.targetPreflight.querySha256 = "b".repeat(64);
  assert.throws(() => validatePackage(value), /restore_evidence_mismatch/);
});

test("rejects restore evidence bound to a different target", () => {
  const value = fixture();
  value.evidence.restore.targetDatabaseId = source.id;
  assert.throws(() => validatePackage(value), /restore_identity_mismatch/);
});

test("rejects an evidence validation report that is not passed", () => {
  const value = fixture();
  value.evidenceValidation.validation.status = "failed";
  assert.throws(() => validatePackage(value), /evidence_validation_not_passed/);
});

test("rejects source export fingerprints that do not match the evidence", () => {
  const value = fixture();
  value.artifacts.sourceExport.sha256 = "c".repeat(64);
  assert.throws(() => validatePackage(value), /export_artifact_mismatch/);
});

test("rejects a validation report fingerprinted against a different evidence file", () => {
  const value = fixture();
  value.evidenceValidation.evidenceArtifact.sha256 = "d".repeat(64);
  assert.throws(() => validatePackage(value), /evidence_validation_not_passed/);
});

test("rejects an operator plan with stale or unrelated target preflight evidence", () => {
  const value = fixture();
  value.plan.targetPreflight = {
    databaseId: target.id, databaseName: target.name, readOnly: true,
    userTableCount: 0, querySha256: "f".repeat(64), observedAt: "2026-12-27T09:00:00.000Z"
  };
  assert.throws(() => validatePackage(value), /operator_plan_mismatch/);
});

test("rejects missing package components without throwing an unclassified runtime error", () => {
  const value = fixture();
  value.plan = null;
  assert.throws(() => validatePackage(value), /package_components_invalid/);
});

test("accepts equivalent timezone-offset timestamps across preflight reports", () => {
  const value = fixture();
  value.preflightReport.targetPreflight.observedAt = "2026-12-27T13:00:00.000+03:00";
  assert.equal(validatePackage(value).verification.preflightEvidenceMatchedAcrossReports, true);
});

test("rejects metadata artifact size drift even when its digest is unchanged", () => {
  const value = fixture();
  value.evidence.metadataArtifact.sizeBytes += 1;
  assert.throws(() => validatePackage(value), /metadata_fingerprint_mismatch/);
});

test("rejects metadata whose target preflight query differs from the validated reports", () => {
  const value = fixture();
  value.metadata.targetPreflight.query = "SELECT 1";
  assert.throws(() => validatePackage(value), /metadata_preflight_mismatch/);
});

test("rejects metadata target-preflight timestamps without an explicit timezone", () => {
  const value = fixture();
  value.metadata.targetPreflight.observedAt = "2026-12-27T10:00:00.000";
  assert.throws(() => validatePackage(value), /metadata_preflight_mismatch/);
});

test("accepts equivalent timezone-offset metadata timestamps across package evidence", () => {
  const value = fixture();
  value.metadata.targetPreflight.observedAt = "2026-12-27T13:00:00.000+03:00";
  assert.equal(validatePackage(value).verification.preflightEvidenceMatchedAcrossReports, true);
});

test("rejects a source region mismatch across the operator plan", () => {
  const value = fixture();
  value.plan.sourceDatabase = { ...source, region: "WEUR" };
  assert.throws(() => validatePackage(value), /operator_plan_mismatch/);
});

test("rejects duplicate artifact filenames that make a retained package ambiguous", () => {
  const value = fixture();
  value.artifacts.targetExport.fileName = value.artifacts.sourceExport.fileName;
  assert.throws(() => validatePackage(value), /artifact_inventory_invalid/);
});

test("rejects unsafe artifact filenames instead of recording paths", () => {
  const value = fixture();
  value.artifacts.sourceExport.fileName = "../source.sql";
  assert.throws(() => validatePackage(value), /artifact_inventory_invalid/);
});

test("rejects unexpected or missing artifact inventory entries", () => {
  const value = fixture();
  delete value.artifacts.preflightReport;
  assert.throws(() => validatePackage(value), /artifact_inventory_invalid/);
});

test("independently revalidates evidence integrity instead of trusting a passed report", () => {
  const value = fixture();
  value.evidence.comparison.targetForeignKeyViolationCount = 1;
  assert.throws(() => validatePackage(value), /restore_evidence_integrity_check_failed/);
});

test("independently rejects restore evidence with a stale target preflight", () => {
  const value = fixture();
  value.evidence.restore.startedAt = "2026-12-27T10:20:01.000Z";
  value.evidence.restore.completedAt = "2026-12-27T10:21:00.000Z";
  assert.throws(() => validatePackage(value), /restore_evidence_invalid_restore_execution/);
});

test("canonical package fingerprint rejects incomplete artifact inventories", () => {
  const value = fixture().artifacts;
  delete value.evidenceValidation;
  assert.throws(() => computePackageFingerprint(value), /artifact_inventory_invalid/);
});

test("canonical package fingerprint rejects unexpected artifact inventory keys", () => {
  const value = { ...fixture().artifacts, extra: { sha256: "a".repeat(64), sizeBytes: 1, fileName: "extra.bin" } };
  assert.throws(() => computePackageFingerprint(value), /artifact_inventory_invalid/);
});

test("canonical package fingerprint rejects duplicate retained basenames", () => {
  const value = fixture().artifacts;
  value.targetExport.fileName = value.sourceExport.fileName;
  assert.throws(() => computePackageFingerprint(value), /artifact_inventory_invalid/);
});

test("canonical package fingerprint rejects path-like artifact names", () => {
  const value = fixture().artifacts;
  value.sourceExport.fileName = "../source.sql";
  assert.throws(() => computePackageFingerprint(value), /artifact_inventory_invalid/);
});

test("canonical package fingerprint rejects invalid digest and byte-size metadata", () => {
  const invalidDigest = fixture().artifacts;
  invalidDigest.plan.sha256 = "not-a-digest";
  assert.throws(() => computePackageFingerprint(invalidDigest), /artifact_inventory_invalid/);
  const invalidSize = fixture().artifacts;
  invalidSize.plan.sizeBytes = 0;
  assert.throws(() => computePackageFingerprint(invalidSize), /artifact_inventory_invalid/);
});
