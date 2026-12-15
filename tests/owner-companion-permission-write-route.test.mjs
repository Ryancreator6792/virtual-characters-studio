import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerCompanionPermissionsRoute } from "../src/companion/owner-companion-permissions-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/permissions";
function req(body) {
  return new Request("https://vcs.example.workers.dev" + PATH, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function dbMock({ current = null, changes = [1, 1], fail = false } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async first() {
              if (fail) throw new Error("D1 read failed");
              return current;
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batchLength: statements.length });
      if (fail) throw new Error("D1 batch failed");
      return changes.map(count => ({ meta: { changes: count } }));
    }
  };
}
function env(DB, enabled = true) {
  return {
    OWNER_ACCESS_EMAIL: OWNER_EMAIL,
    OWNER_COMPANION_PERMISSION_WRITES_ENABLED: enabled ? "true" : "false",
    DB
  };
}
const valid = {
  capability: "project_metadata_write",
  enabled: true,
  expectedRevision: 0
};

test("write route rejects unauthenticated and non-owner requests before D1", async () => {
  for (const identity of [undefined, access("other@example.com")]) {
    const DB = dbMock();
    const response = await handleOwnerCompanionPermissionsRoute(
      req(valid), env(DB), identity
    );
    assert.ok(response.status === 401 || response.status === 403);
    assert.equal(DB.calls.length, 0);
  }
});

test("write route is disabled unless the Worker feature flag is explicitly true", async () => {
  const DB = dbMock();
  const response = await handleOwnerCompanionPermissionsRoute(
    req(valid), env(DB, false), access()
  );
  assert.equal(response.status, 503);
  assert.equal(DB.calls.length, 0);
});

test("write route rejects malformed bodies and unknown capabilities", async () => {
  const cases = [
    { ...valid, enabled: "true" },
    { ...valid, capability: "root_access" },
    { ...valid, expectedRevision: -1 },
    { ...valid, unexpected: "field" }
  ];
  for (const body of cases) {
    const DB = dbMock();
    const response = await handleOwnerCompanionPermissionsRoute(
      req(body), env(DB), access()
    );
    assert.equal(response.status, 400);
    assert.equal(DB.calls.length, 0);
  }
});

test("write route rejects stale revisions before the batch", async () => {
  const DB = dbMock({ current: { enabled: 0, revision: 3 } });
  const response = await handleOwnerCompanionPermissionsRoute(
    req({ ...valid, expectedRevision: 2 }), env(DB), access()
  );
  assert.equal(response.status, 409);
  assert.equal(DB.calls.length, 1);
});

test("write route batches the grant update and append-only audit insert", async () => {
  const DB = dbMock();
  const response = await handleOwnerCompanionPermissionsRoute(req(valid), env(DB), access());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.permission.enabled, true);
  assert.equal(body.permission.revision, 1);
  assert.equal(body.audit.recorded, true);
  assert.equal(body.safety.actionExecution, false);
  assert.ok(DB.calls.some(call => call.batchLength === 3));
  const statements = DB.calls.filter(call => call.sql && /ON CONFLICT|INSERT INTO owner_companion_audit_log/.test(call.sql));
  assert.match(statements[0].sql, /ON CONFLICT/);
  assert.match(statements[1].sql, /INSERT INTO owner_companion_audit_log/);
  assert.match(statements[1].sql, /WHERE EXISTS/);
  assert.equal(body.permission.updatedAt, statements[0].values[2]);
  const guard = DB.calls.find(call => call.sql && /SELECT NULL, 'owner', 'action_attempted', 'failed'/.test(call.sql));
  assert.ok(guard, "batch must include a rollback guard for a missing audit event");
});

test("write route fails closed if the audit insert reports no committed row", async () => {
  const DB = dbMock({ changes: [1, 0] });
  const response = await handleOwnerCompanionPermissionsRoute(req(valid), env(DB), access());
  assert.equal(response.status, 409);
});

test("write route returns unavailable when D1 batch fails", async () => {
  const DB = dbMock({ fail: true });
  const response = await handleOwnerCompanionPermissionsRoute(req(valid), env(DB), access());
  assert.equal(response.status, 503);
});

console.log("Owner Companion permission write route tests passed.");
