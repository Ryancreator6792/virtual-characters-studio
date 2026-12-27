import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EMPTY_TARGET_QUERY, validatePreflight } from "../scripts/validate-d1-independent-target-preflight.mjs";

const scriptPath = fileURLToPath(new URL("../scripts/validate-d1-independent-target-preflight.mjs", import.meta.url));
const source = { name: "vcs-durable-task-source-lab", id: "1732c15a-699c-46c7-bb8b-53955dc4a124", region: "EEUR", identityAssurance: "wrangler_info_verified" };
const target = { name: "vcs-durable-task-restore-target", id: "2732c15a-699c-46c7-bb8b-53955dc4a124", region: "EEUR", identityAssurance: "wrangler_info_verified" };
function metadata(overrides = {}) {
  return {
    schemaVersion: "1.0.0",
    rehearsalId: "vcs-independent-restore-preflight-01",
    environment: "non-production",
    sourceDatabase: { ...source },
    targetDatabase: { ...target },
    targetPreflight: {
      databaseName: target.name,
      databaseId: target.id,
      identityAssurance: "wrangler_info_verified",
      observedAt: "2026-12-27T09:30:00Z",
      readOnly: true,
      userTableCount: 0,
      query: EMPTY_TARGET_QUERY
    },
    ...overrides
  };
}
function runCli(value) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-target-preflight-"));
  const input = path.join(directory, "metadata.json");
  const output = path.join(directory, "report.json");
  fs.writeFileSync(input, JSON.stringify(value));
  const result = spawnSync(process.execPath, [scriptPath, "--metadata", input, "--output", output], { encoding: "utf8" });
  const report = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, "utf8")) : null;
  return { directory, result, report };
}

test("accepts a read-only zero-table preflight bound to the exact independent target", () => {
  const result = validatePreflight(metadata());
  assert.equal(result.target.id, target.id);
  assert.equal(result.preflight.userTableCount, 0);
});
test("rejects Production environment", () => {
  assert.throws(() => validatePreflight(metadata({ environment: "production" })), /non_production_only/);
});
test("rejects Production-like source and target names", () => {
  assert.throws(() => validatePreflight(metadata({ sourceDatabase: { ...source, name: "vcs-prod-source" } })), /database_identity_unverified/);
  assert.throws(() => validatePreflight(metadata({ targetDatabase: { ...target, name: "vcs-production-target" } })), /database_identity_unverified/);
});
test("rejects preflight evidence bound to another target UUID or name", () => {
  assert.throws(() => validatePreflight(metadata({ targetPreflight: { ...metadata().targetPreflight, databaseId: source.id } })), /preflight_target_identity_mismatch/);
  assert.throws(() => validatePreflight(metadata({ targetPreflight: { ...metadata().targetPreflight, databaseName: source.name } })), /preflight_target_identity_mismatch/);
});
test("rejects a non-empty or non-read-only target observation", () => {
  assert.throws(() => validatePreflight(metadata({ targetPreflight: { ...metadata().targetPreflight, userTableCount: 1 } })), /target_not_verified_empty/);
  assert.throws(() => validatePreflight(metadata({ targetPreflight: { ...metadata().targetPreflight, readOnly: false } })), /target_not_verified_empty/);
});
test("rejects a substituted or weakened emptiness query", () => {
  assert.throws(() => validatePreflight(metadata({ targetPreflight: { ...metadata().targetPreflight, query: "SELECT 1" } })), /preflight_query_mismatch/);
});
test("rejects missing, malformed, or unzoned observation timestamps", () => {
  for (const observedAt of [undefined, "yesterday", "2026-12-27T09:30:00"]) {
    assert.throws(() => validatePreflight(metadata({ targetPreflight: { ...metadata().targetPreflight, observedAt } })), /preflight_timestamp_invalid/);
  }
});
test("rejects identical source and target identities", () => {
  assert.throws(() => validatePreflight(metadata({ targetDatabase: { ...target, id: source.id } })), /independent_target_required/);
});
test("CLI emits a non-executing report with metadata fingerprint", () => {
  const run = runCli(metadata());
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.report.executionPolicy.executesCommands, false);
    assert.equal(run.report.executionPolicy.remoteMutationsPerformed, false);
    assert.equal(run.report.executionPolicy.restoreAuthorized, false);
    assert.equal(run.report.metadataArtifact.sha256.length, 64);
    assert.equal(JSON.parse(run.result.stdout).status, "passed");
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
test("CLI refuses to overwrite an existing report", () => {
  const run = runCli(metadata());
  try {
    const second = spawnSync(process.execPath, [scriptPath, "--metadata", path.join(run.directory, "metadata.json"), "--output", path.join(run.directory, "report.json")], { encoding: "utf8" });
    assert.equal(second.status, 1);
    assert.match(second.stderr, /EEXIST|preflight_validation_failed/);
  } finally { fs.rmSync(run.directory, { recursive: true, force: true }); }
});
