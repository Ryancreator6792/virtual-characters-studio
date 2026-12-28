import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumePreflightPageRoute } from "../src/companion/owner-manual-resume-preflight-page.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/manual-resume-preflight";
function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("preflight page ignores unrelated paths and permits GET only", async () => {
  assert.equal(await handleOwnerManualResumePreflightPageRoute(request("/health"), {}, access()), null);
  const response = await handleOwnerManualResumePreflightPageRoute(
    request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(response.status, 405);
});

test("preflight page requires the verified owner identity", async () => {
  const missing = await handleOwnerManualResumePreflightPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, undefined
  );
  const other = await handleOwnerManualResumePreflightPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access("other@example.com")
  );
  assert.equal(missing.status, 401);
  assert.equal(other.status, 403);
});

test("preflight page is protected, read-only, and calls only the GET preflight endpoint", async () => {
  const response = await handleOwnerManualResumePreflightPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Manual Resume Policy Preflight/);
  assert.match(html, /positive result is only a policy candidate/i);
  assert.match(html, /manual-resume-preflights/);
  assert.match(html, /id="historyLink" href="#" hidden/);
  assert.match(html, /function updateHistoryLink\(\)/);
  assert.match(html, /manual-resume-history\?taskId=/);
  assert.match(html, /Number\.isSafeInteger\(Number\(id\)\)/);
  assert.match(html, /addEventListener\("input",updateHistoryLink\)/);
  assert.match(html, /method:"GET"/);
  assert.match(html, /textContent/);
  assert.doesNotMatch(html, /method:"POST"|method:"PUT"|method:"DELETE"|<form\b/i);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("preflight page preloads only a valid positive safe task ID", async () => {
  const valid = await handleOwnerManualResumePreflightPageRoute(
    request(PATH + "?taskId=73"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const invalid = await handleOwnerManualResumePreflightPageRoute(
    request(PATH + "?taskId=0"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const validHtml = await valid.text();
  const invalidHtml = await invalid.text();
  assert.match(validHtml, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(validHtml, /byId\("taskId"\)\.value=requested/);
  assert.match(validHtml, /Number\.isSafeInteger\(Number\(requested\)\)/);
  assert.match(invalidHtml, /The supplied task ID is invalid/);
});

test("main Worker serves the owner-authenticated preflight page", async () => {
  const response = await worker.fetch(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, { access: access() }
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Manual Resume Policy Preflight/);
});
