import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { REQUIRED_MIGRATIONS } from "../scripts/d1-required-migration-ledger.mjs";

const scriptPath = fileURLToPath(new URL("../scripts/validate-d1-independent-restore-evidence.mjs", import.meta.url));
const tables = [
  "d1_migrations", "agent_tasks", "agent_task_queue_inbox", "agent_task_effects",
  "agent_task_effect_events", "agent_task_recovery_audit", "agent_task_reconciliation_leases",
  "agent_task_reconciliation_audit", "owner_reconciliation_approvals", "owner_reconciliation_approval_audit",
  "owner_reconciliation_resolution_commits", "owner_manual_resume_authorizations",
  "owner_manual_resume_authorization_audit"
];
const invariantKeys = [
  "legacy_processing_rows_not_reclaimed", "lease_metadata_consistent",
  "effect_event_identity_consistent", "outbox_event_identity_consistent"
];
const source = { name: "vcs-durable-task-source-lab", id: "1732c15a-699c-46c7-bb8b-53955dc4a124", region: "EEUR", identityAssurance: "wrangler_info_verified" };
const target = { name: "vcs-durable-task-restore-target", id: "2732c15a-699c-46c7-bb8b-53955dc4a124", region: "EEUR", identityAssurance: "wrangler_info_verified" };

function createEvidence(overrides = {}) {
  const counts = Object.fromEntries(tables.map(name => [name, 2]));
  return {
    schemaVersion: "1.1.0", rehearsalId: "vcs-independent-restore-2026-12-26",
    environment: "non-production", scope: "independent_database_full_durable_task_restore",
    profile: "durable-task", sourceDatabase: { ...source }, targetDatabase: { ...target },
    targetPreflight: {
      databaseName: target.name, databaseId: target.id, identityAssurance: "wrangler_info_verified",
      observedAt: "2026-12-26T09:55:00.000Z", readOnly: true, userTableCount: 0,
      querySha256: "4185e597216464b7a2b1967d6283f8050bd487f55765baebac99550da62bdd1b"
    },
    artifact: { sha256: "a".repeat(64), sizeBytes: 4096, exportMethod: "wrangler_d1_export_remote" },
    targetArtifact: { sha256: "c".repeat(64), sizeBytes: 4096, exportMethod: "wrangler_d1_export_remote" },
    metadataArtifact: { sha256: "e".repeat(64), sizeBytes: 512 },
    restore: {
      completed: true, method: "wrangler_d1_execute_remote_sql_file",
      sourceDatabaseId: source.id, targetDatabaseId: target.id, targetDatabaseName: target.name,
      queriesProcessed: 25, rowsRead: 120, rowsWritten: 118, bookmarkBefore: "00000001-00000000-0000514c",
      bookmarkAfter: "00000008-00000006-0000514d",
      startedAt: "2026-12-26T10:00:00.000Z", completedAt: "2026-12-26T10:01:00.000Z"
    },
    comparison: {
      schemaMatched: true, sourceSchemaSha256: "b".repeat(64), targetSchemaSha256: "b".repeat(64),
      sourceMigrationLedger: [...REQUIRED_MIGRATIONS], targetMigrationLedger: [...REQUIRED_MIGRATIONS],
      sourceTableCounts: { ...counts }, targetTableCounts: { ...counts },
      sourceIntegrityCheck: "ok", targetIntegrityCheck: "ok",
      sourceForeignKeyViolationCount: 0, targetForeignKeyViolationCount: 0,
      sourceExportSha256: "a".repeat(64), targetExportSha256: "c".repeat(64),
      sourceInvariantCounts: Object.fromEntries(invariantKeys.map(key => [key, 0])),
      targetInvariantCounts: Object.fromEntries(invariantKeys.map(key => [key, 0]))
    },
    verification: { readOnlyCompleted: true, selectedInvariantsMatched: true, checkedInvariantCount: 4 },
    limitations: [
      "Evidence is operator-recorded and is not cryptographic attestation.",
      "A successful Non-Production restore does not certify Production recovery."
    ],
    ...overrides
  };
}

function runValidator(evidence) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-independent-d1-evidence-"));
  const input = path.join(directory, "evidence.json");
  const output = path.join(directory, "report.json");
  fs.writeFileSync(input, JSON.stringify(evidence));
  const result = spawnSync(process.execPath, [scriptPath, "--input", input, "--output", output], { encoding: "utf8" });
  const report = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, "utf8")) : null;
  return { directory, result, report };
}

test("accepts structurally complete independent Non-Production durable-task restore evidence", () => {
  const run = runValidator(createEvidence());
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.report.validation.status, "passed");
    assert.equal(run.report.assurance, "structural_consistency_only");
    assert.equal(run.report.rehearsalId, "vcs-independent-restore-2026-12-26");
    assert.equal(JSON.stringify(run.report).includes("1732c15a"), false);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects legacy aggregate-only evidence schema", () => {
  const run = runValidator(createEvidence({ schemaVersion: "1.0.0" }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_evidence_schema"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects Production evidence", () => {
  const run = runValidator(createEvidence({ environment: "production" }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "non_production_only"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects restore metadata bound to a different target database", () => {
  const restore = { ...createEvidence().restore, targetDatabaseId: source.id, targetDatabaseName: source.name };
  const run = runValidator(createEvidence({ restore }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_restore_execution"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects source and target that resolve to the same D1 identity", () => {
  const run = runValidator(createEvidence({ targetDatabase: { ...source, name: source.name } }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "independent_target_required"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects probe-only export profile", () => {
  const run = runValidator(createEvidence({ profile: "backup-restore-probe" }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "durable_task_profile_required"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects schema fingerprint mismatch", () => {
  const comparison = { ...createEvidence().comparison, targetSchemaSha256: "c".repeat(64) };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "schema_comparison_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects migration ledger mismatch", () => {
  const comparison = { ...createEvidence().comparison, targetMigrationLedger: REQUIRED_MIGRATIONS.slice(0, -1) };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "migration_ledger_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a matching but incomplete migration ledger", () => {
  const incomplete = REQUIRED_MIGRATIONS.slice(0, -1);
  const comparison = { ...createEvidence().comparison, sourceMigrationLedger: incomplete, targetMigrationLedger: [...incomplete] };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "migration_ledger_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a migration ledger with duplicate entries", () => {
  const duplicate = [...REQUIRED_MIGRATIONS];
  duplicate[duplicate.length - 1] = duplicate[duplicate.length - 2];
  const comparison = { ...createEvidence().comparison, sourceMigrationLedger: duplicate, targetMigrationLedger: [...duplicate] };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "migration_ledger_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a migration ledger with entries in the wrong order", () => {
  const reordered = [...REQUIRED_MIGRATIONS];
  [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  const comparison = { ...createEvidence().comparison, sourceMigrationLedger: reordered, targetMigrationLedger: [...reordered] };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "migration_ledger_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects mismatched durable-task table counts", () => {
  const counts = { ...createEvidence().comparison.targetTableCounts, agent_tasks: 1 };
  const comparison = { ...createEvidence().comparison, targetTableCounts: counts };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "table_count_comparison_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects extra table-count keys even when source and target agree", () => {
  const comparison = {
    ...createEvidence().comparison,
    sourceTableCounts: { ...createEvidence().comparison.sourceTableCounts, unexpected_table: 0 },
    targetTableCounts: { ...createEvidence().comparison.targetTableCounts, unexpected_table: 0 }
  };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "table_count_comparison_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects an incomplete table-count inventory", () => {
  const targetTableCounts = { ...createEvidence().comparison.targetTableCounts };
  delete targetTableCounts.owner_manual_resume_authorization_audit;
  const comparison = { ...createEvidence().comparison, targetTableCounts };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "table_count_comparison_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects non-integer or negative table counts", () => {
  const sourceTableCounts = { ...createEvidence().comparison.sourceTableCounts, agent_tasks: -1 };
  const comparison = { ...createEvidence().comparison, sourceTableCounts };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "table_count_comparison_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects source-side integrity failures independently", () => {
  const comparison = { ...createEvidence().comparison, sourceIntegrityCheck: "failed" };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "integrity_check_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects source-side foreign-key violations independently", () => {
  const comparison = { ...createEvidence().comparison, sourceForeignKeyViolationCount: 1 };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "integrity_check_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target-side foreign-key violations independently", () => {
  const comparison = { ...createEvidence().comparison, targetForeignKeyViolationCount: 1 };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "integrity_check_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target-side integrity failures independently", () => {
  const comparison = { ...createEvidence().comparison, targetIntegrityCheck: "failed" };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "integrity_check_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects unverified target identity", () => {
  const targetDatabase = { ...target, identityAssurance: "caller_asserted" };
  const run = runValidator(createEvidence({ targetDatabase }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_database_identity"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects missing read-only invariant verification", () => {
  const verification = { readOnlyCompleted: false, selectedInvariantsMatched: false, checkedInvariantCount: 0 };
  const run = runValidator(createEvidence({ verification }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "read_only_verification_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects source export fingerprint that is not bound to the artifact", () => {
  const comparison = { ...createEvidence().comparison, sourceExportSha256: "d".repeat(64) };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "export_artifact_fingerprint_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a malformed target export fingerprint", () => {
  const comparison = { ...createEvidence().comparison, targetExportSha256: "not-a-sha256" };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "export_artifact_fingerprint_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target export fingerprint that is not bound to the target artifact", () => {
  const comparison = { ...createEvidence().comparison, targetExportSha256: "d".repeat(64) };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "export_artifact_fingerprint_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a missing target artifact fingerprint", () => {
  const run = runValidator(createEvidence({ targetArtifact: null }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_target_backup_artifact"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects missing or malformed metadata provenance fingerprint", () => {
  const run = runValidator(createEvidence({ metadataArtifact: { sha256: "invalid", sizeBytes: 512 } }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_metadata_fingerprint"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects source-side nonzero invariant evidence", () => {
  const comparison = {
    ...createEvidence().comparison,
    sourceInvariantCounts: { ...createEvidence().comparison.sourceInvariantCounts, lease_metadata_consistent: 1 }
  };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "read_only_invariant_evidence_invalid"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target-side nonzero invariant evidence independently", () => {
  const comparison = {
    ...createEvidence().comparison,
    targetInvariantCounts: { ...createEvidence().comparison.targetInvariantCounts, effect_event_identity_consistent: 1 }
  };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "read_only_invariant_evidence_invalid"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target-side invariant evidence omitted from the manifest", () => {
  const comparison = { ...createEvidence().comparison };
  delete comparison.targetInvariantCounts;
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "read_only_invariant_evidence_invalid"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects extra selected invariant keys", () => {
  const comparison = {
    ...createEvidence().comparison,
    targetInvariantCounts: { ...createEvidence().comparison.targetInvariantCounts, unexpected_invariant: 0 }
  };
  const run = runValidator(createEvidence({ comparison }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "read_only_invariant_evidence_invalid"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("requires the exact selected invariant count rather than an arbitrary positive count", () => {
  const verification = { ...createEvidence().verification, checkedInvariantCount: 3 };
  const run = runValidator(createEvidence({ verification }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "read_only_verification_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a target preflight query fingerprint that is not the canonical empty-target query", () => {
  const targetPreflight = { ...createEvidence().targetPreflight, querySha256: "f".repeat(64) };
  const run = runValidator(createEvidence({ targetPreflight }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_target_preflight"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target preflight without verified Wrangler identity assurance", () => {
  const targetPreflight = { ...createEvidence().targetPreflight, identityAssurance: "caller_asserted" };
  const run = runValidator(createEvidence({ targetPreflight }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_target_preflight"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects target preflight evidence that is stale at restore start", () => {
  const targetPreflight = { ...createEvidence().targetPreflight, observedAt: "2026-12-26T09:00:00.000Z" };
  const run = runValidator(createEvidence({ targetPreflight }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_restore_execution"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a restore timeline that completes before it starts", () => {
  const restore = { ...createEvidence().restore, completedAt: "2026-12-26T09:59:00.000Z" };
  const run = runValidator(createEvidence({ restore }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_restore_execution"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});

test("rejects a target preflight bound to another database", () => {
  const targetPreflight = { ...createEvidence().targetPreflight, databaseId: source.id };
  const run = runValidator(createEvidence({ targetPreflight }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "invalid_target_preflight"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
