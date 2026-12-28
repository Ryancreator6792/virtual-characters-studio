import test from "node:test";
import vm from "node:vm";
import assert from "node:assert/strict";
import { handleOwnerRecoveryWorkspacePageRoute } from "../src/companion/owner-recovery-workspace-page.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/recovery-workspace";
function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("workspace page ignores unrelated paths and permits GET only", async () => {
  assert.equal(await handleOwnerRecoveryWorkspacePageRoute(request("/health"), {}, access()), null);
  const response = await handleOwnerRecoveryWorkspacePageRoute(
    request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(response.status, 405);
});

test("workspace page requires the verified owner identity", async () => {
  const missing = await handleOwnerRecoveryWorkspacePageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, undefined
  );
  const other = await handleOwnerRecoveryWorkspacePageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access("other@example.com")
  );
  assert.equal(missing.status, 401);
  assert.equal(other.status, 403);
});

test("workspace page is owner-only, read-only, no-store, and uses existing GET sources", async () => {
  const response = await handleOwnerRecoveryWorkspacePageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Durable Recovery Workspace/);
  assert.match(html, /api\/companion\/owner\/overview/);
  assert.match(html, /recoveryCandidates/);
  assert.match(html, /manualResumeDispatch/);
  assert.match(html, /recovery-inspections\//);
  assert.match(html, /manual-resume-preflight\?taskId=/);
  assert.match(html, /manual-resume-history\?taskId=/);
  assert.match(html, /textContent/);
  assert.match(html, /method:"GET"/);
  assert.doesNotMatch(html, /method:"POST"|method:"PUT"|method:"DELETE"|<form\b/i);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("workspace validates an optional task ID before preloading inspection", async () => {
  const response = await handleOwnerRecoveryWorkspacePageRoute(
    request(PATH + "?taskId=73"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const invalid = await handleOwnerRecoveryWorkspacePageRoute(
    request(PATH + "?taskId=0"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const html = await response.text();
  const invalidHtml = await invalid.text();
  assert.match(html, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(html, /validId\(requested\)/);
  assert.match(invalidHtml, /The supplied task ID is invalid/);
});

test("main Worker serves the owner-authenticated recovery workspace", async () => {
  const response = await worker.fetch(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, { access: access() }
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Durable Recovery Workspace/);
});


test("workspace client references existing DOM elements and parses as valid JavaScript", async () => {
  const response = await handleOwnerRecoveryWorkspacePageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const html = await response.text();
  const declaredIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  const referencedIds = [...new Set([...html.matchAll(/byId\("([^"]+)"\)/g)].map(match => match[1]))];
  const missingIds = referencedIds.filter(id => !declaredIds.has(id));
  assert.deepEqual(missingIds, []);
  const scriptPattern = /<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/i;
  const script = html.match(scriptPattern);
  assert.match("<SCRIPT data-test=\"true\">globalThis.ready = true;</SCRIPT >", scriptPattern);
  assert.match("<SCRIPT>globalThis.ready = true;</SCRIPT\t\n bar>", scriptPattern);
  assert.ok(script, "workspace client script must be present");
  assert.doesNotThrow(() => new vm.Script(script[1]), "workspace client script must parse");
  assert.match(script[1], /byId\("inspection"\)/);
  assert.doesNotMatch(script[1], /byId\("inspectionPanel"\)/);
});
