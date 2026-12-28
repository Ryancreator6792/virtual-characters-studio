import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumeHistoryPageRoute } from "../src/companion/owner-manual-resume-history-page.js";
import worker from "../src/entry.js";
import { handleOwnerOperationsDashboardPageRoute } from "../src/agents/owner-operations-dashboard-page.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/manual-resume-history";
function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("manual resume history page ignores unrelated paths", async () => {
  assert.equal(await handleOwnerManualResumeHistoryPageRoute(
    request("/health"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  ), null);
});

test("manual resume history page allows GET only", async () => {
  const response = await handleOwnerManualResumeHistoryPageRoute(
    request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(response.status, 405);
});

test("manual resume history page rejects missing and non-owner identities", async () => {
  const missing = await handleOwnerManualResumeHistoryPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, undefined
  );
  const nonOwner = await handleOwnerManualResumeHistoryPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access("other@example.com")
  );
  assert.equal(missing.status, 401);
  assert.equal(nonOwner.status, 403);
});

test("manual resume history page is read-only and requests only the owner GET inspection endpoint", async () => {
  let databaseCalls = 0;
  const response = await handleOwnerManualResumeHistoryPageRoute(
    request(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: { prepare() { databaseCalls++; throw new Error("No D1 query expected."); } } },
    access()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Manual Resume Authorization History/);
  assert.match(html, /Read-only owner view/);
  assert.match(html, /manual-resume-authorization-inspections/);
  assert.match(html, /manual-resume-preflight\?taskId=/);
  assert.match(html, /updatePreflightLink/);
  assert.match(html, /method:"GET"/);
  assert.match(html, /textContent/);
  assert.doesNotMatch(html, /method:"POST"|method:"PUT"|method:"DELETE"|<form\b/i);
  assert.equal(databaseCalls, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("manual resume history page preloads only a valid task ID from its query string", async () => {
  const valid = await handleOwnerManualResumeHistoryPageRoute(
    request(PATH + "?taskId=73"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const invalid = await handleOwnerManualResumeHistoryPageRoute(
    request(PATH + "?taskId=0"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const validHtml = await valid.text();
  const invalidHtml = await invalid.text();
  assert.match(validHtml, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(validHtml, /byId\("taskId"\)\.value=requestedTaskId/);
  assert.match(validHtml, /Number\.isSafeInteger\(Number\(requestedTaskId\)\)/);
  assert.match(invalidHtml, /The supplied task ID is invalid/);
});

test("owner operations dashboard links queued task IDs to protected resume history", async () => {
  const response = await handleOwnerOperationsDashboardPageRoute(
    new Request("https://vcs.example.workers.dev/owner-operations")
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /manual-resume-history\?taskId=/);
  assert.match(html, /Number\.isSafeInteger\(taskId\)&&taskId>0/);
  assert.match(html, /encodeURIComponent\(String\(taskId\)\)/);
});

test("main Worker serves the owner-authenticated manual resume history page", async () => {
  const response = await worker.fetch(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, { access: access() }
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Manual Resume Authorization History/);
});
