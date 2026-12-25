import test from "node:test";
import assert from "node:assert/strict";
import { auditWorkflowText, auditWorkflowDirectory } from "../scripts/github-actions-security-policy.mjs";

test("accepts an explicitly read-only workflow", () => {
  const source = `name: Safe workflow
on:
  pull_request:
permissions:
  contents: read
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - run: node --version
`;
  assert.deepEqual(auditWorkflowText(source), []);
});

test("rejects workflows without explicit token permissions", () => {
  const source = `name: Missing permissions
on:
  push:
jobs:
  validate:
    runs-on: ubuntu-latest
`;
  assert.ok(auditWorkflowText(source).some((error) => error.includes("missing explicit top-level permissions")));
});

test("rejects write permissions", () => {
  const source = `name: Excessive permissions
on:
  push:
permissions:
  contents: read
  pull-requests: write
`;
  assert.ok(auditWorkflowText(source).some((error) => error.includes("write permission is prohibited")));
});

test("rejects pull_request_target", () => {
  const source = `name: Unsafe trigger
on:
  pull_request_target:
permissions:
  contents: read
`;
  assert.ok(auditWorkflowText(source).some((error) => error.includes("pull_request_target is prohibited")));
});

test("all repository workflows comply with the least-privilege baseline", () => {
  const result = auditWorkflowDirectory();
  assert.ok(result.workflowCount >= 1);
  assert.deepEqual(result.errors, []);
});
