import test from "node:test";
import assert from "node:assert/strict";
import { findUnpinnedActions } from "../scripts/github-actions-sha-pinning-policy.mjs";

test("accepts a full 40-character commit SHA", () => {
  assert.deepEqual(
    findUnpinnedActions("      uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4"),
    [],
  );
});

test("rejects mutable version tags", () => {
  const failures = findUnpinnedActions("      uses: actions/checkout@v4", "workflow.yml");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reference, "actions/checkout@v4");
});

test("ignores local reusable workflow paths", () => {
  assert.deepEqual(findUnpinnedActions("      uses: ./.github/workflows/reusable.yml"), []);
});
