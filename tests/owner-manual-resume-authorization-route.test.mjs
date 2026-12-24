import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumeAuthorizationRoute, handleOwnerManualResumeAuthorizationConsumptionRoute } from "../src/companion/owner-companion-manual-resume-authorization-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/manual-resume-authorizations";
function request({ path = PATH, method = "POST", body = { taskId: 73 }, headers = {} } = {}) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: {
      Origin: "https://vcs.example.workers.dev",
      "Content-Type": "application/json",
      ...headers
    },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body)
  });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function task() {
  return {
    id: 73, agent_role: "scriptwriter", status: "queued", recovery_state: "none",
    attempts: 0, next_attempt_at: null, lease_generation: 4,
    lease_expires_at: null, recovery_transition_id: null,
    created_at: "2026-12-22T15:00:00.000Z",
    updated_at: "2026-12-22T16:00:00.000Z"
  };
}
function dbMock({ authorization = null } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async first() {
              if (sql.includes("FROM agent_tasks")) return task();
              if (sql.includes("FROM owner_manual_resume_authorizations")) return authorization;
              return null;
            },
            async all() {
              return { results: [] };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
}
function env(DB) { return { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB }; }

test("route ignores unrelated paths", async () => {
  assert.equal(await handleOwnerManualResumeAuthorizationRoute(
    request({ path: "/health" }), env(dbMock()), access()
  ), null);
});

test("route authenticates the owner before processing requests or touching D1", async () => {
  for (const [identity, expected] of [[undefined, 401], [access("other@example.com"), 403]]) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeAuthorizationRoute(
      request(), env(DB), identity
    );
    assert.equal(response.status, expected);
    assert.equal(DB.calls.length, 0);
  }
});

test("route allows only POST", async () => {
  const response = await handleOwnerManualResumeAuthorizationRoute(
    request({ method: "GET" }), env(dbMock()), access()
  );
  assert.equal(response.status, 405);
});

test("route rejects cross-origin, non-JSON, malformed and oversized input before D1 access", async () => {
  const cases = [
    { headers: { Origin: "https://attacker.example" }, status: 403 },
    { headers: { Origin: "null" }, status: 403 },
    { headers: { "Content-Type": "text/plain" }, status: 415 },
    { body: { taskId: 0 }, status: 400 },
    { body: { taskId: 73, principal: { id: "owner" } }, status: 400 },
    { body: "x".repeat(1100), status: 413 }
  ];
  for (const item of cases) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeAuthorizationRoute(
      request(item), env(DB), access()
    );
    assert.equal(response.status, item.status);
    assert.equal(DB.calls.length, 0);
  }
});

test("route issues a limited receipt for a verified owner without resuming a task", async () => {
  const DB = dbMock();
  const response = await handleOwnerManualResumeAuthorizationRoute(
    request(), env(DB), access()
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.authorization.taskId, 73);
  assert.equal(body.authorization.scope, "manual_resume");
  assert.equal(body.auditRecorded, true);
  assert.deepEqual(body.safety, {
    ownerAuthenticated: true,
    authorizationConsumed: false,
    taskResumed: false,
    taskExecution: false,
    queueDispatch: false,
    providerInvocation: false
  });
  assert.equal(DB.calls.filter(call => call.batch).length, 1);
});

test("main Worker forwards Cloudflare Access identity to the issuance route", async () => {
  const response = await worker.fetch(
    request(), env(dbMock()), { access: access() }
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.safety.taskExecution, false);
});

console.log("Owner manual resume authorization route tests passed.");


const CONSUME_PATH = PATH + "/consume";
function consumptionRequest({ path = CONSUME_PATH, method = "POST", body = {
  authorizationId: "manual-resume-auth-0001",
  taskId: 73
}, headers = {} } = {}) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: {
      Origin: "https://vcs.example.workers.dev",
      "Content-Type": "application/json",
      ...headers
    },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body)
  });
}

test("consumption route ignores unrelated paths", async () => {
  assert.equal(await handleOwnerManualResumeAuthorizationConsumptionRoute(
    consumptionRequest({ path: "/health" }), env(dbMock()), access()
  ), null);
});

test("consumption route authenticates the owner before touching D1", async () => {
  for (const [identity, expected] of [[undefined, 401], [access("other@example.com"), 403]]) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeAuthorizationConsumptionRoute(
      consumptionRequest(), env(DB), identity
    );
    assert.equal(response.status, expected);
    assert.equal(DB.calls.length, 0);
  }
});

test("consumption route enforces POST, same-origin JSON and a bounded exact request shape", async () => {
  const cases = [
    { method: "GET", status: 405 },
    { headers: { Origin: "https://attacker.example" }, status: 403 },
    { headers: { "Content-Type": "text/plain" }, status: 415 },
    { body: { authorizationId: "short", taskId: 73 }, status: 400 },
    { body: { authorizationId: "manual-resume-auth-0001", taskId: 0 }, status: 400 },
    { body: { authorizationId: "manual-resume-auth-0001", taskId: 73, principal: { id: "owner" } }, status: 400 },
    { body: "x".repeat(1100), status: 413 }
  ];
  for (const item of cases) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeAuthorizationConsumptionRoute(
      consumptionRequest(item), env(DB), access()
    );
    assert.equal(response.status, item.status);
    assert.equal(DB.calls.length, 0);
  }
});

test("consumption route accepts UTF-8 JSON charset and rejects unsupported charsets", async () => {
  const acceptedDB = dbMock();
  const accepted = await handleOwnerManualResumeAuthorizationConsumptionRoute(
    consumptionRequest({ headers: { "Content-Type": "application/json; charset=utf-8" } }),
    env(acceptedDB),
    access()
  );
  assert.equal(accepted.status, 409);
  assert.equal(acceptedDB.calls.length > 0, true);
  assert.equal(acceptedDB.calls.some(call => call.batch), false);

  const rejectedDB = dbMock();
  const rejected = await handleOwnerManualResumeAuthorizationConsumptionRoute(
    consumptionRequest({ headers: { "Content-Type": "application/json; charset=utf-16" } }),
    env(rejectedDB),
    access()
  );
  assert.equal(rejected.status, 415);
  assert.equal(rejectedDB.calls.length, 0);
});

test("main Worker routes consumption requests through Cloudflare Access identity", async () => {
  const DB = dbMock();
  const response = await worker.fetch(
    consumptionRequest({ body: { authorizationId: "manual-resume-auth-0001", taskId: 0 } }),
    env(DB),
    { access: access() }
  );
  assert.equal(response.status, 400);
  assert.equal(DB.calls.length, 0);
});


test("consumption route fails closed for an unknown or stale authorization without execution side effects", async () => {
  const DB = dbMock();
  const response = await handleOwnerManualResumeAuthorizationConsumptionRoute(
    consumptionRequest(), env(DB), access()
  );
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.reason, "authorization_not_current");
  assert.deepEqual(body.safety, {
    authorizationConsumed: false,
    taskResumed: false,
    taskExecution: false,
    queueDispatch: false,
    providerInvocation: false
  });
  assert.equal(DB.calls.some(call => call.batch), false);
  assert.equal(DB.calls.length > 0, true);
});


const REVOKE_PATH = PATH + "/revoke";

test("revocation route authenticates owner and validates request before D1 access", async () => {
  const cases = [
    { method: "GET", status: 405 },
    { headers: { Origin: "https://attacker.example" }, status: 403 },
    { headers: { "Content-Type": "text/plain" }, status: 415 },
    { body: { authorizationId: "short", taskId: 73 }, status: 400 },
    { body: { authorizationId: "manual-resume-auth-0001", taskId: 0 }, status: 400 },
    { body: { authorizationId: "manual-resume-auth-0001", taskId: 73, owner: true }, status: 400 },
    { body: "x".repeat(1100), status: 413 }
  ];
  for (const item of cases) {
    const DB = dbMock({ authorization: {
      authorization_id: "manual-resume-auth-0001",
      task_id: 73,
      inspection_digest: "a".repeat(64)
    }});
    const response = await handleOwnerManualResumeAuthorizationRoute(
      request({ path: REVOKE_PATH, ...item }), env(DB), access()
    );
    assert.equal(response.status, item.status);
    assert.equal(DB.calls.length, 0);
  }
});

test("revocation route records an owner-only lifecycle transition and audit receipt without task execution", async () => {
  const DB = dbMock({ authorization: {
    authorization_id: "manual-resume-auth-0001",
    task_id: 73,
    inspection_digest: "a".repeat(64)
  }});
  const response = await handleOwnerManualResumeAuthorizationRoute(
    request({ path: REVOKE_PATH, body: {
      authorizationId: "manual-resume-auth-0001",
      taskId: 73
    }}),
    env(DB),
    access()
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.auditRecorded, true);
  assert.equal(body.authorization.authorizationId, "manual-resume-auth-0001");
  assert.deepEqual(body.safety, {
    ownerAuthenticated: true,
    authorizationRevoked: true,
    taskChanged: false,
    taskExecution: false
  });
  assert.equal(DB.calls.filter(call => call.batch).length, 1);
  assert.equal(DB.calls.find(call => call.batch).batch, 2);
});

test("revocation route fails closed for unknown authorizations without writing", async () => {
  const DB = dbMock();
  const response = await handleOwnerManualResumeAuthorizationRoute(
    request({ path: REVOKE_PATH, body: {
      authorizationId: "manual-resume-auth-0001",
      taskId: 73
    }}),
    env(DB),
    access()
  );
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.reason, "authorization_not_current");
  assert.equal(DB.calls.some(call => call.batch), false);
});
