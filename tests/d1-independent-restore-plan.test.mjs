import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPlan } from "../scripts/prepare-d1-independent-restore-plan.mjs";

const scriptPath = fileURLToPath(new URL("../scripts/prepare-d1-independent-restore-plan.mjs", import.meta.url));
const source = {
  name: "vcs-durable-task-source-lab",
  id: "1732c15a-699c-46c7-bb8b-53955dc4a124",
  region: "EEUR",
  identityAssurance: "wrangler_info_verified"
};
const target = {
  name: "vcs-durable-task-restore-target",
  id: "2732c15a-699c-46c7-bb8b-53955dc4a124",
  region: "EEUR",
  identityAssurance: "wrangler_info_verified"
};
function metadata(overrides = {}) {
  return {
    schemaVersion: "1.0.0",
    rehearsalId: "vcs-independent-restore-plan-01",
    environment: "non-production",
    sourceDatabase: { ...source },
    targetDatabase: { ...target },
    ...overrides
  };
}
function runCli(value) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-d1-restore-plan-"));
  const input = path.join(directory, "metadata.json");
  const output = path.join(directory, "plan.json");
  fs.writeFileSync(input, JSON.stringify(value));
  const result = spawnSync(process.execPath, [scriptPath, "--metadata", input, "--output", output], { encoding: "utf8" });
  const plan = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, "utf8")) : null;
  return { directory, result, plan };
}

test("builds a non-executing plan bound to two distinct verified Non-Production databases", () => {
  const plan = buildPlan(metadata());
  assert.equal(plan.assurance, "operator_preflight_only");
  assert.equal(plan.executionPolicy.executesCommands, false);
  assert.equal(plan.executionPolicy.remoteMutationsPerformed, false);
  assert.equal(plan.executionPolicy.explicitApprovalRequiredBeforeRemoteExecution, true);
  assert.deepEqual(plan.steps.map(step => step.operation), ["remote_read", "remote_read", "remote_write", "remote_read"]);
  assert.equal(plan.steps[0].id, "verify-target-empty");
  assert.match(plan.steps[0].command.at(-1), /user_table_count/);
  assert.match(plan.steps[0].acceptance, /equal 0/);
  assert.deepEqual(plan.steps[2].command, [
    "npx", "wrangler", "d1", "execute", target.name, "--remote", "--file",
    "./artifacts/source-d1-export.sql"
  ]);
  assert.equal(plan.steps.some(step => step.command.includes("--yes") || step.command.includes("--skip-confirmation")), false);
});

test("rejects Production environment metadata", () => {
  assert.throws(() => buildPlan(metadata({ environment: "production" })), /non_production_only/);
});

test("rejects a database name that identifies Production", () => {
  assert.throws(() => buildPlan(metadata({
    targetDatabase: { ...target, name: "vcs-production-restore-target" }
  })), /database_identity_unverified/);
});

test("rejects caller-asserted database identity", () => {
  assert.throws(() => buildPlan(metadata({
    targetDatabase: { ...target, identityAssurance: "caller_asserted" }
  })), /database_identity_unverified/);
});

test("rejects source and target with the same UUID", () => {
  assert.throws(() => buildPlan(metadata({
    targetDatabase: { ...target, id: source.id }
  })), /independent_target_required/);
});

test("rejects source and target with the same name", () => {
  assert.throws(() => buildPlan(metadata({
    targetDatabase: { ...target, name: source.name }
  })), /independent_target_required/);
});

test("CLI writes a plan without executing remote commands", () => {
  const run = runCli(metadata());
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.plan.executionPolicy.executesCommands, false);
    assert.equal(run.plan.executionPolicy.remoteMutationsPerformed, false);
    assert.equal(run.plan.metadataArtifact.sha256.length, 64);
    assert.equal(JSON.parse(run.result.stdout).status, "ready_for_operator_review");
  } finally {
    fs.rmSync(run.directory, { recursive: true, force: true });
  }
});

test("CLI refuses to overwrite an existing plan", () => {
  const run = runCli(metadata());
  try {
    const second = spawnSync(process.execPath, [
      scriptPath, "--metadata", path.join(run.directory, "metadata.json"),
      "--output", path.join(run.directory, "plan.json")
    ], { encoding: "utf8" });
    assert.equal(second.status, 1);
    assert.match(second.stderr, /EEXIST|plan_generation_failed/);
  } finally {
    fs.rmSync(run.directory, { recursive: true, force: true });
  }
});
