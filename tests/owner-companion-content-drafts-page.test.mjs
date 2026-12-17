import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/entry.js";
import { handleOwnerCompanionContentDraftsPageRoute } from "../src/companion/owner-companion-content-drafts-page.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/content-drafts";
function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("content drafts page ignores unrelated paths", async () => {
  assert.equal(await handleOwnerCompanionContentDraftsPageRoute(
    request("/health"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  ), null);
});

test("content drafts page requires GET", async () => {
  const response = await handleOwnerCompanionContentDraftsPageRoute(
    request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(response.status, 405);
});

test("content drafts page rejects missing or non-owner identity", async () => {
  const missing = await handleOwnerCompanionContentDraftsPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, undefined
  );
  const other = await handleOwnerCompanionContentDraftsPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access("other@example.com")
  );
  assert.equal(missing.status, 401);
  assert.equal(other.status, 403);
});

test("content drafts page is owner-only, no-store and exposes draft-only controls", async () => {
  const response = await handleOwnerCompanionContentDraftsPageRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Content Drafts/);
  assert.match(html, /unpublished content/);
  assert.match(html, /method:selectedId===null\?"POST":"PATCH"/);
  assert.match(html, /content_draft_write/);
  assert.match(html, /Publishing is never available/);
  assert.doesNotMatch(html, /publishButton|publishContent|method:"PUBLISH"/i);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("main Worker serves the authenticated content drafts workspace", async () => {
  const response = await worker.fetch(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, { access: access() }
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Content Drafts/);
  assert.match(html, /Audit history/);
});

console.log("Owner Companion content drafts workspace tests passed.");
