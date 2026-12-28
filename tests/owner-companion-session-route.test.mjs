import test from "node:test";
import assert from "node:assert/strict";

import {
  resolveOwnerAccessPrincipal
} from "../src/companion/owner-access-identity.js";
import {
  handleOwnerCompanionSessionRoute
} from "../src/companion/owner-companion-session-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";

function makeRequest(path, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}

function makeAccess(email = OWNER_EMAIL) {
  return {
    async getIdentity() {
      return { email, name: "Test Identity" };
    }
  };
}

test("owner identity requires a Cloudflare Access execution context", async () => {
  const result = await resolveOwnerAccessPrincipal({
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.reason, "access_required");
});

test("owner identity fails closed when the owner email is not configured", async () => {
  const result = await resolveOwnerAccessPrincipal({
    access: makeAccess(),
    expectedEmail: ""
  });

  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.reason, "owner_identity_not_configured");
});

test("owner identity matches the configured email case-insensitively", async () => {
  const result = await resolveOwnerAccessPrincipal({
    access: makeAccess("OWNER@EXAMPLE.COM"),
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.principal, {
    authenticated: true,
    type: "owner",
    id: "owner"
  });
});

test("a different Access identity is rejected", async () => {
  const result = await resolveOwnerAccessPrincipal({
    access: makeAccess("someone-else@example.com"),
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.reason, "owner_identity_mismatch");
});

test("owner identity cannot be forged by overriding the trusted function call property", async () => {
  let actualInvocations = 0;
  const access = {};
  async function getIdentity() {
    actualInvocations += 1;
    assert.equal(this, access);
    return { email: "attacker@example.com" };
  }
  getIdentity.call = async () => ({ email: OWNER_EMAIL });
  access.getIdentity = getIdentity;

  const result = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(actualInvocations, 1);
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.reason, "owner_identity_mismatch");
});

test("a throwing Access identity method accessor fails closed without retrying lookup", async () => {
  let getterCalls = 0;
  const access = Object.defineProperty({}, "getIdentity", {
    get() {
      getterCalls += 1;
      throw new Error("identity accessor unavailable");
    }
  });

  const result = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(getterCalls, 1);
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.reason, "identity_unavailable");
});

test("owner identity snapshots the trusted method once and preserves its receiver", async () => {
  let getterCalls = 0;
  let methodCalls = 0;
  const access = {};
  Object.defineProperty(access, "getIdentity", {
    get() {
      getterCalls += 1;
      return async function getTrustedIdentity() {
        methodCalls += 1;
        assert.equal(this, access);
        return { email: OWNER_EMAIL };
      };
    }
  });

  const result = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(getterCalls, 1);
  assert.equal(methodCalls, 1);
  assert.equal(result.ok, true);
});

test("a throwing identity email accessor fails closed", async () => {
  const access = {
    async getIdentity() {
      return Object.defineProperty({}, "email", {
        get() {
          throw new Error("identity claim unavailable");
        }
      });
    }
  };

  const result = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.reason, "identity_missing");
});

test("missing identity and identity provider errors fail closed", async () => {
  const missing = await resolveOwnerAccessPrincipal({
    access: { async getIdentity() { return {}; } },
    expectedEmail: OWNER_EMAIL
  });
  const failed = await resolveOwnerAccessPrincipal({
    access: { async getIdentity() { throw new Error("provider failure"); } },
    expectedEmail: OWNER_EMAIL
  });

  assert.equal(missing.status, 401);
  assert.equal(missing.reason, "identity_missing");
  assert.equal(failed.status, 401);
  assert.equal(failed.reason, "identity_unavailable");
});

test("session route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionSessionRoute(
      makeRequest("/health"),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
      makeAccess()
    ),
    null
  );
});

test("session route requires GET", async () => {
  const response = await handleOwnerCompanionSessionRoute(
    makeRequest("/api/companion/owner/session", "POST"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );

  assert.equal(response.status, 405);
});

test("session route rejects requests without Cloudflare Access", async () => {
  const response = await handleOwnerCompanionSessionRoute(
    makeRequest("/api/companion/owner/session"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    undefined
  );

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Unauthorized." });
});

test("session route rejects identities that do not match the configured owner", async () => {
  const response = await handleOwnerCompanionSessionRoute(
    makeRequest("/api/companion/owner/session"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess("not-owner@example.com")
  );

  assert.equal(response.status, 403);
});

test("session route returns a Persian, read-only owner context without exposing email", async () => {
  const response = await handleOwnerCompanionSessionRoute(
    makeRequest("/api/companion/owner/session"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.session.mode, "owner");
  assert.equal(body.session.principalId, "owner");
  assert.equal(body.session.locale, "fa");
  assert.equal(body.session.scope, "owner_operations");
  assert.equal(body.session.permissions.readOnly, true);
  assert.equal(body.session.permissions.databaseWrites, false);
  assert.equal(body.session.permissions.taskExecution, false);
  assert.equal(body.session.permissions.aiCalls, false);
  assert.equal(body.session.permissions.paidServices, false);
  assert.equal(body.session.permissions.audioRetention, false);
  assert.ok(body.session.capabilities.includes("read_platform_health"));
  assert.doesNotMatch(JSON.stringify(body), /owner@example\.com/i);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("owner may select a supported locale without changing any other AI defaults", async () => {
  const response = await handleOwnerCompanionSessionRoute(
    makeRequest("/api/companion/owner/session?locale=tr"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.session.locale, "tr");
});

test("main Worker forwards Cloudflare Access identity to the session route", async () => {
  const response = await worker.fetch(
    makeRequest("/api/companion/owner/session"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    { access: makeAccess() }
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.session.locale, "fa");
});

console.log("Owner Companion Access identity tests passed.");
