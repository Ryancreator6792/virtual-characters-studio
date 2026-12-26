import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const routeUrl = new URL("../src/companion/owner-reconciliation-preflight-route.js", import.meta.url);
const serviceUrl = new URL("../src/agents/owner-reconciliation-preflight.js", import.meta.url);

async function source(url) {
  return readFile(url, "utf8");
}

function staticImports(code) {
  return [...code.matchAll(/^\\s*import\\s+.*?\\s+from\\s+["']([^"']+)["'];?\\s*$/gm)]
    .map(match => match[1])
    .sort();
}

test("owner preflight route has only identity and read-only preflight dependencies", async () => {
  const code = await source(routeUrl);
  assert.deepEqual(staticImports(code), [
    "../agents/owner-reconciliation-preflight.js",
    "./owner-access-identity.js"
  ]);
  assert.doesNotMatch(code, /\\bimport\\s*\\(/);
  assert.doesNotMatch(code, /\\brequire\\s*\\(/);
  assert.doesNotMatch(code, /\\b(?:fetch|setTimeout|setInterval)\\s*\\(/);
});

test("owner preflight service depends only on identity, evidence verification, and pure policy", async () => {
  const code = await source(serviceUrl);
  assert.deepEqual(staticImports(code), [
    "../companion/owner-access-identity.js",
    "./agent-task-recovery-evidence-integrity.js",
    "./owner-reconciliation-authorization-policy.js"
  ]);
  assert.doesNotMatch(code, /\\bimport\\s*\\(/);
  assert.doesNotMatch(code, /\\brequire\\s*\\(/);
  assert.doesNotMatch(code, /\\b(?:db|database)\\s*\\.\\s*(?:batch|exec|run)\\s*\\(/i);
});

test("owner preflight SQL statements are read-only SELECT queries", async () => {
  const code = await source(serviceUrl);
  const statements = [...code.matchAll(/db\\.prepare\\(\\s*"([\\s\\S]*?)"\\s*\\)/g)]
    .map(match => match[1].trim());
  assert.equal(statements.length, 3);
  assert.ok(statements.every(statement => /^SELECT\\b/i.test(statement)));
  assert.doesNotMatch(code, /\\b(?:INSERT\\s+INTO|UPDATE\\s+[a-z_]|DELETE\\s+FROM|REPLACE\\s+INTO)\\b/i);
});
