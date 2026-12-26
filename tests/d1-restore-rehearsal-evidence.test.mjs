import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("../scripts/validate-d1-restore-rehearsal-evidence.mjs", import.meta.url));
const database = {"name":"vcs-durable-task-backup-restore-lab","id":"1732c15a-699c-46c7-bb8b-53955dc4a124","region":"EEUR","identityAssurance":"wrangler_info_verified"};
function createEvidence(overrides = {}) {
  return {
    schemaVersion: "1.0.0",
    rehearsalId: "vcs-d1-lab-rehearsal-2026-12-26",
    environment: "non-production",
    scope: "same_database_table_recreation",
    sourceDatabase: { ...database },
    targetDatabase: { ...database },
    artifact: { sha256: "0cffbe826179d029a622ac0f92ffde089c691645af9f5ca3d2698bda89bb9606", sizeBytes: 516, exportMethod: "wrangler_d1_export_remote" },
    restore: {
      completed: true, method: "wrangler_d1_execute_remote_sql_file", queriesProcessed: 5, rowsRead: 8, rowsWritten: 7,
      bookmarkBefore: "00000001-00000000-0000514c-84867341a3217d97e20f25a201702a7e",
      bookmarkAfter: "00000008-00000006-0000514d-e214dfcdce37b3e35ada636a13c8aa77"
    },
    verification: { readbackCompleted: true, expectedRowCount: 2, actualRowCount: 2, rowsMatched: true },
    limitations: [
      "The rehearsal recreated one synthetic probe table in the same disposable D1 database.",
      "This evidence does not establish a separate-database restore or full durable-task recovery."
    ],
    ...overrides
  };
}
function runValidator(evidence) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-restore-evidence-"));
  const input = path.join(directory, "evidence.json");
  const output = path.join(directory, "report.json");
  fs.writeFileSync(input, JSON.stringify(evidence));
  const result = spawnSync(process.execPath, [scriptPath, "--input", input, "--output", output], { encoding: "utf8" });
  const report = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, "utf8")) : null;
  return { directory, result, report };
}
test("validates the recorded disposable Non-Production D1 probe rehearsal", () => {
  const run = runValidator(createEvidence());
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.report.validation.status, "passed");
    assert.equal(run.report.assurance, "structural_consistency_only");
    assert.equal(run.report.rehearsalId, "vcs-d1-lab-rehearsal-2026-12-26");
    assert.ok(!JSON.stringify(run.report).includes("0cffbe826179d029"));
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
test("rejects Production evidence", () => {
  const run = runValidator(createEvidence({ environment: "production" }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "non_production_only"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
test("rejects a claimed separate target in the same-database rehearsal profile", () => {
  const targetDatabase = { ...database, id: "2732c15a-699c-46c7-bb8b-53955dc4a124" };
  const run = runValidator(createEvidence({ targetDatabase }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "same_database_scope_mismatch"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
test("rejects mismatched remote read-back counts", () => {
  const verification = { readbackCompleted: true, expectedRowCount: 2, actualRowCount: 1, rowsMatched: false };
  const run = runValidator(createEvidence({ verification }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "readback_verification_failed"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
test("rejects evidence without verified database identity", () => {
  const sourceDatabase = { ...database, identityAssurance: "caller_asserted" };
  const run = runValidator(createEvidence({ sourceDatabase }));
  try { assert.equal(run.result.status, 1); assert.equal(run.report.validation.errorCode, "database_identity_not_verified"); }
  finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
