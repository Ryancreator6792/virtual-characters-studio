import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumeAuthorizationInspectionRoute } from "../src/companion/owner-manual-resume-authorization-inspection-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PREFIX = "/api/companion/owner/manual-resume-authorization-inspections/";
function request({ taskId = 73, method = "GET" } = {}) {
  return new Request("https://vcs.example.workers.dev" + PREFIX + taskId, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function dbMock(rows = []) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return { async all() { return { results: rows }; } };
        }
      };
    }
  };
}
function env(DB) { return { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB }; }

test("inspection route ignores unrelated paths", async () => {
  assert.equal(await handleOwnerManualResumeAuthorizationInspectionRoute(
    new Request("https://vcs.example.workers.dev/health"), env(dbMock()), access()
  ), null);
});

test("inspection route authenticates owner before querying D1", async () => {
  for (const [identity, expected] of [[undefined, 401], [access("other@example.com"), 403]]) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
      request(), env(DB), identity
    );
    assert.equal(response.status, expected);
    assert.equal(DB.calls.length, 0);
  }
});

test("inspection route is GET-only and rejects malformed task IDs", async () => {
  const methodResponse = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request({ method: "POST" }), env(dbMock()), access()
  );
  assert.equal(methodResponse.status, 405);
  for (const taskId of ["0", "-1", "1x", "9007199254740992"]) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
      request({ taskId }), env(DB), access()
    );
    assert.equal(response.status, 400);
    assert.equal(DB.calls.length, 0);
  }
});

test("inspection returns bounded privacy-minimized lifecycle history without side effects", async () => {
  const DB = dbMock([
    {
      authorization_id: "secret-authorization-id-0001",
      issued_at: "2026-12-28T08:00:00.000Z",
      expires_at: "2026-12-28T08:15:00.000Z",
      revoked_at: null,
      consumed_at: "2026-12-28T08:03:00.000Z",
      event_type: "issued",
      event_at: "2026-12-28T08:00:00.000Z"
    },
    {
      authorization_id: "secret-authorization-id-0001",
      issued_at: "2026-12-28T08:00:00.000Z",
      expires_at: "2026-12-28T08:15:00.000Z",
      revoked_at: null,
      consumed_at: "2026-12-28T08:03:00.000Z",
      event_type: "consumed",
      event_at: "2026-12-28T08:03:00.000Z"
    }
  ]);
  const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request(), env(DB), access()
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "available");
  assert.equal(body.authorizations.length, 1);
  assert.equal(body.authorizations[0].lifecycle, "consumed");
  assert.deepEqual(body.authorizations[0].events, [
    { type: "issued", at: "2026-12-28T08:00:00.000Z" },
    { type: "consumed", at: "2026-12-28T08:03:00.000Z" }
  ]);
  assert.equal(JSON.stringify(body).includes("secret-authorization-id"), false);
  assert.equal(JSON.stringify(body).includes("inspection_digest"), false);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.authorizationConsumed, false);
  assert.equal(DB.calls.length, 1);
  assert.equal(DB.calls[0].values[0], 73);
  assert.equal(DB.calls[0].values[1], 101);
});

test("inspection reports unavailable storage and malformed rows fail closed", async () => {
  const unavailable = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request(), env(null), access()
  );
  assert.equal(unavailable.status, 503);

  const malformed = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request(), env(dbMock([{ authorization_id: "bad" }])), access()
  );
  assert.equal(malformed.status, 503);
  const body = await malformed.json();
  assert.equal(body.status, "unavailable");
  assert.deepEqual(body.authorizations, []);
});

test("main Worker routes the owner inspection through Cloudflare Access identity", async () => {
  const response = await worker.fetch(
    request({ taskId: 0 }), env(dbMock()), { access: access() }
  );
  assert.equal(response.status, 400);
});

console.log("Owner manual-resume authorization inspection tests passed.");
