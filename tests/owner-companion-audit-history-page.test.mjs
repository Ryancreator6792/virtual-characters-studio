import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerCompanionAuditHistoryPageRoute } from "../src/companion/owner-companion-audit-history-page.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/audit-history";
function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("audit history page ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionAuditHistoryPageRoute(
      request("/health"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
    ),
    null
  );
});

test("audit history page allows GET only", async () => {
  const response = await handleOwnerCompanionAuditHistoryPageRoute(
    request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(response.status, 405);
});

test("audit history page rejects missing and non-owner identities", async () => {
  const missing = await handleOwnerCompanionAuditHistoryPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, undefined
  );
  const nonOwner = await handleOwnerCompanionAuditHistoryPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access("other@example.com")
  );
  assert.equal(missing.status, 401);
  assert.equal(nonOwner.status, 403);
});

test("audit history page is protected, read-only, and does not query D1", async () => {
  let databaseCalls = 0;
  const response = await handleOwnerCompanionAuditHistoryPageRoute(
    request(),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: { prepare() { databaseCalls++; throw new Error("No D1 query expected."); } }
    },
    access()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Audit History/);
  assert.match(html, /Read-only audit view/);
  assert.match(html, /api\/companion\/owner\/audit/);
  assert.match(html, /method:"GET"/);
  assert.doesNotMatch(html, /method:"PUT"|method:"POST"|<form\b/i);
  assert.match(html, /textContent/);
  assert.match(html, /Filters apply to the currently loaded page/);
  assert.equal(databaseCalls, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("main Worker serves the owner-authenticated audit history page", async () => {
  const response = await worker.fetch(
    request(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    { access: access() }
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Owner Companion Audit History/);
});
