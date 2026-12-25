import test from "node:test";
import assert from "node:assert/strict";
import {
  auditWorkflowActionPins,
  findUnpinnedActions,
  listWorkflowFiles,
  WORKFLOW_DIRECTORY
} from "../scripts/github-actions-sha-pinning-policy.mjs";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("accepts a full 40-character commit SHA", () => {
  assert.deepEqual(
    findUnpinnedActions("      uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4"),
    [],
  );
});

test("rejects mutable version tags and reports the source line", () => {
  const failures = findUnpinnedActions(
    "steps:\n  - name: Checkout\n    uses: actions/checkout@v4",
    "workflow.yml",
  );
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reference, "actions/checkout@v4");
  assert.equal(failures[0].line, 3);
});

test("rejects compact step action references", () => {
  assert.deepEqual(
    findUnpinnedActions("- uses: actions/checkout@v4", "workflow.yml"),
    [{ file: "workflow.yml", line: 1, reference: "actions/checkout@v4" }],
  );
});

test("ignores local reusable workflow and Docker action references", () => {
  assert.deepEqual(
    findUnpinnedActions([
      "      uses: ./.github/workflows/reusable.yml",
      "      uses: docker://alpine:3.20",
    ].join("\n")),
    [],
  );
});

test("discovers every root workflow YAML file in stable order", () => {
  const files = listWorkflowFiles();
  assert.ok(files.length >= 70);
  assert.deepEqual(files, [...files].sort());
  assert.ok(files.every(file => file.startsWith(WORKFLOW_DIRECTORY + "/")));
});

test("repository-wide audit rejects no mutable external action references", () => {
  assert.deepEqual(auditWorkflowActionPins(), []);
});

test("repository-wide audit discovers newly added workflow files", () => {
  const root = mkdtempSync(join(tmpdir(), "vcs-workflow-pin-audit-"));
  try {
    const directory = join(root, WORKFLOW_DIRECTORY);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, "new-workflow.yml"),
      "jobs:\n  test:\n    steps:\n      - uses: actions/checkout@v4\n"
    );
    assert.deepEqual(auditWorkflowActionPins(root), [{
      file: join(WORKFLOW_DIRECTORY, "new-workflow.yml"),
      line: 4,
      reference: "actions/checkout@v4"
    }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
