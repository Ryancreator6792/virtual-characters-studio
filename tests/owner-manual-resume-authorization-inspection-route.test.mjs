import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumeAuthorizationInspectionRoute } from "../src/companion/owner-manual-resume-authorization-inspection-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PREFIX = "/api/companion/owner/manual-resume-authorization-inspections/";
const DIGEST = "a".repeat(64);
function request({ taskId = 73, method = "GET" } = {}) {
  return new Request("https://vcs.example.workers.dev" + PREFIX + taskId, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function authRow({
  authorizationId = "secret-authorization-id-0001",
  issuedAt = "2026-12-28T08:00:00.000Z",
  expiresAt = "2026-12-28T08:15:00.000Z",
  revokedAt = null,
  consumedAt = null,
  eventType = "issued",
  eventAt = issuedAt,
  eventId = "secret-audit-event-0001",
  ownerId = "owner",
  taskId = 73,
  digest = DIGEST,
  auditOwnerId = ownerId,
  auditTaskId = taskId,
  auditDigest = digest
} = {}) {
  return {
    authorization_id: authorizationId,
    owner_id: ownerId,
    task_id: taskId,
    inspection_digest: digest,
    issued_at: issuedAt,
    expires_at: expiresAt,
    revoked_at: revokedAt,
    consumed_at: consumedAt,
    audit_event_id: eventId,
    audit_owner_id: auditOwnerId,
    audit_task_id: auditTaskId,
    audit_inspection_digest: auditDigest,
    event_type: eventType,
    event_at: eventAt
  };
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

test("inspection returns complete privacy-minimized lifecycle history without side effects", async () => {
  const DB = dbMock([
    authRow({ consumedAt: "2026-12-28T08:03:00.000Z" }),
    authRow({
      eventType: "consumed",
      eventAt: "2026-12-28T08:03:00.000Z",
      consumedAt: "2026-12-28T08:03:00.000Z",
      eventId: "secret-audit-event-0002"
    })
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
  assert.equal(JSON.stringify(body).includes("secret-audit-event"), false);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.authorizationConsumed, false);
  assert.equal(DB.calls.length, 1);
  assert.equal(DB.calls[0].values[0], 73);
  assert.equal(DB.calls[0].values[1], 21);
  assert.equal(DB.calls[0].values[2], 64);
  assert.match(DB.calls[0].sql, /WITH selected_authorizations AS/);
  assert.match(DB.calls[0].sql, /ORDER BY issued_at DESC, authorization_id DESC/);
});

test("inspection paginates by authorization records rather than joined receipt rows", async () => {
  const rows = [];
  for (let index = 0; index < 21; index += 1) {
    const suffix = String(index).padStart(4, "0");
    rows.push(authRow({
      authorizationId: "secret-authorization-id-" + suffix,
      eventId: "secret-audit-event-" + suffix,
      issuedAt: new Date(Date.parse("2026-12-28T08:00:00.000Z") + index * 1000).toISOString(),
      expiresAt: new Date(Date.parse("2026-12-28T08:15:00.000Z") + index * 1000).toISOString()
    }));
  }
  rows.reverse();
  const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request(), env(dbMock(rows)), access()
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.authorizations.length, 20);
  assert.equal(body.hasMore, true);
  assert.equal(body.authorizations[0].issuedAt, rows[0].issued_at);
  assert.equal(body.authorizations[19].issuedAt, rows[19].issued_at);
});

test("inspection fails closed when issued receipt is missing", async () => {
  const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request(), env(dbMock([{
      ...authRow(),
      audit_event_id: null,
      audit_owner_id: null,
      audit_task_id: null,
      audit_inspection_digest: null,
      event_type: null,
      event_at: null
    }])), access()
  );
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).authorizations, []);
});

test("inspection fails closed on mismatched or duplicate audit receipts", async () => {
  const cases = [
    [authRow({ auditOwnerId: "other" })],
    [authRow({ auditTaskId: 74 })],
    [authRow({ auditDigest: "b".repeat(64) })],
    [
      authRow(),
      authRow({ eventId: "secret-audit-event-0002" })
    ],
    [
      authRow(),
      authRow({
        eventType: "consumed",
        eventAt: "2026-12-28T08:03:00.000Z",
        consumedAt: "2026-12-28T08:03:00.000Z",
        eventId: "secret-audit-event-0002"
      }),
      authRow({
        eventType: "revoked",
        eventAt: "2026-12-28T08:04:00.000Z",
        revokedAt: "2026-12-28T08:04:00.000Z",
        eventId: "secret-audit-event-0003"
      })
    ]
  ];
  for (const rows of cases) {
    const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
      request(), env(dbMock(rows)), access()
    );
    assert.equal(response.status, 503);
    assert.deepEqual((await response.json()).authorizations, []);
  }
});

test("inspection fails closed when bounded join look-ahead is exceeded", async () => {
  const rows = Array.from({ length: 64 }, (_, index) => authRow({
    authorizationId: "secret-authorization-id-" + String(index).padStart(4, "0"),
    eventId: "secret-audit-event-" + String(index).padStart(4, "0")
  }));
  const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
    request(), env(dbMock(rows)), access()
  );
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).authorizations, []);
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
