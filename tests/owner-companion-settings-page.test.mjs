import test from "node:test";
import assert from "node:assert/strict";

import {
  handleOwnerCompanionSettingsPageRoute
} from "../src/companion/owner-companion-settings-page.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/settings";

function makeRequest(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function makeAccess(email = OWNER_EMAIL) {
  return {
    async getIdentity() {
      return { email };
    }
  };
}

test("settings page ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionSettingsPageRoute(
      makeRequest("/health"),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
      makeAccess()
    ),
    null
  );
});

test("settings page allows GET only", async () => {
  const response = await handleOwnerCompanionSettingsPageRoute(
    makeRequest(PATH, "POST"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  assert.equal(response.status, 405);
});

test("settings page rejects missing Cloudflare Access identity", async () => {
  const response = await handleOwnerCompanionSettingsPageRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    undefined
  );
  assert.equal(response.status, 401);
});

test("settings page rejects non-owner identity", async () => {
  const response = await handleOwnerCompanionSettingsPageRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess("another-user@example.com")
  );
  assert.equal(response.status, 403);
});

test("settings page renders owner-confirmed controls but never accesses D1 directly", async () => {
  let databaseCalls = 0;
  const response = await handleOwnerCompanionSettingsPageRoute(
    makeRequest(),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: {
        prepare() {
          databaseCalls += 1;
          throw new Error("Page rendering must not query D1.");
        }
      }
    },
    makeAccess()
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /Owner Companion Settings/);
  assert.match(html, /Permission catalog/);
  assert.match(html, /Confirm permission change/);
  assert.match(html, /expectedRevision/);
  assert.match(html, /method:"PUT"/);
  assert.match(html, /permissionWritesEnabled===true/);
  assert.match(html, /dialog\.showModal\(\)/);
  assert.match(html, /audit-history/);
  assert.match(html, /textContent/);
  assert.equal(databaseCalls, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("main Worker serves the authenticated settings page", async () => {
  const response = await worker.fetch(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    { access: makeAccess() }
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /Owner Companion Settings/);
  assert.match(html, /Enable permission/);
  assert.match(html, /Revoke permission/);
});

console.log("Owner Companion settings controls tests passed.");
