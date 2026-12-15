import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerCompanionAuditRoute } from "../src/companion/owner-companion-audit-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/audit";
const event = (overrides = {}) => ({
  event_id: "12345678-1234-4123-8123-123456789abc",
  actor_id: "owner",
  event_type: "permission_changed",
  capability: "project_metadata_write",
  previous_enabled: 0,
  new_enabled: 1,
  outcome: "allowed",
  correlation_id: "12345678-1234-4123-8123-123456789abc",
  source_route: "/api/companion/owner/permissions",
  created_at: "2026-12-15T10:00:00.000Z",
  ...overrides
});
function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function dbMock(rows = [], fail = false) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async all() {
              if (fail) throw new Error("D1 read failed");
              return { results: rows };
            }
          };
        }
      };
    }
  };
}
function env(DB) {
  return { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB };
}

test("audit route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionAuditRoute(request("/health"), env(dbMock()), access()),
    null
  );
});

test("audit route allows only GET", async () => {
  const response = await handleOwnerCompanionAuditRoute(
    request(PATH, "POST"), env(dbMock()), access()
  );
  assert.equal(response.status, 405);
});

test("audit route authenticates owner before querying D1", async () => {
  for (const [identity, expected] of [[undefined, 401], [access("other@example.com"), 403]]) {
    const DB = dbMock();
    const response = await handleOwnerCompanionAuditRoute(request(), env(DB), identity);
    assert.equal(response.status, expected);
    assert.equal(DB.calls.length, 0);
  }
});

test("audit route returns a safe empty history for a new installation", async () => {
  const DB = dbMock([]);
  const response = await handleOwnerCompanionAuditRoute(request(), env(DB), access());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.deepEqual(body.events, []);
  assert.deepEqual(body.pagination, { limit: 20, hasMore: false, nextCursor: null });
  assert.deepEqual(body.safety, {
    ownerAuthenticated: true,
    readOnly: true,
    databaseWrites: false,
    auditMutation: false,
    actionExecution: false,
    sensitivePayloadsOmitted: true
  });
  assert.match(DB.calls[0].sql, /^\s*SELECT/i);
  assert.doesNotMatch(DB.calls[0].sql, /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("audit route returns sanitized event fields and omits sensitive payload columns", async () => {
  const DB = dbMock([event()]);
  const response = await handleOwnerCompanionAuditRoute(request(), env(DB), access());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.events.length, 1);
  assert.equal(body.events[0].actor, "owner");
  assert.equal(body.events[0].previousEnabled, false);
  assert.equal(body.events[0].newEnabled, true);
  assert.equal(body.events[0].eventId, event().event_id);
  assert.equal("targetId" in body.events[0], false);
  assert.equal("parameterSummary" in body.events[0], false);
  assert.doesNotMatch(DB.calls[0].sql, /target_id|parameter_summary_json|approval_id/i);
});

test("audit route paginates deterministically with a validated cursor", async () => {
  const rows = [
    event({ event_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", created_at: "2026-12-15T10:02:00.000Z" }),
    event({ event_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", created_at: "2026-12-15T10:01:00.000Z" })
  ];
  const firstDB = dbMock(rows);
  const firstResponse = await handleOwnerCompanionAuditRoute(
    request(PATH + "?limit=1"), env(firstDB), access()
  );
  const first = await firstResponse.json();
  assert.equal(first.pagination.hasMore, true);
  assert.equal(typeof first.pagination.nextCursor, "string");

  const secondDB = dbMock([rows[1]]);
  const secondResponse = await handleOwnerCompanionAuditRoute(
    request(PATH + "?limit=1&cursor=" + encodeURIComponent(first.pagination.nextCursor)),
    env(secondDB), access()
  );
  const second = await secondResponse.json();
  assert.equal(secondResponse.status, 200);
  assert.equal(second.events[0].eventId, rows[1].event_id);
  assert.match(secondDB.calls[0].sql, /created_at < \?/);
});

test("audit route rejects malformed pagination and cursor input", async () => {
  for (const query of [
    "?limit=0", "?limit=51", "?limit=abc", "?limit=1&limit=2",
    "?cursor=not-a-valid-cursor"
  ]) {
    const DB = dbMock();
    const response = await handleOwnerCompanionAuditRoute(
      request(PATH + query), env(DB), access()
    );
    assert.equal(response.status, 400);
    assert.equal(DB.calls.length, 0);
  }
});

test("audit route fails closed on unavailable storage and malformed rows", async () => {
  const unavailable = await handleOwnerCompanionAuditRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(unavailable.status, 503);

  const failed = await handleOwnerCompanionAuditRoute(
    request(), env(dbMock([], true)), access()
  );
  assert.equal(failed.status, 503);

  for (const badRow of [
    event({ actor_id: "not-owner" }),
    event({ event_type: "unknown_event" }),
    event({ capability: "unknown_capability" }),
    event({ outcome: "unknown_outcome" }),
    event({ previous_enabled: 7 })
  ]) {
    const response = await handleOwnerCompanionAuditRoute(
      request(), env(dbMock([badRow])), access()
    );
    assert.equal(response.status, 503);
  }
});

test("main Worker routes the owner audit history endpoint", async () => {
  const response = await worker.fetch(request(), env(dbMock()), { access: access() });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.deepEqual(body.events, []);
});

console.log("Owner Companion audit history route tests passed.");
