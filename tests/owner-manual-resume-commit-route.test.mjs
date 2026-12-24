import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumeCommitRoute } from "../src/companion/owner-manual-resume-commit-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/manual-resume-authorizations/commit";

function request({ path = PATH, method = "POST", body = {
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

function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

function dbMock() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async first() { return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      return [];
    }
  };
}

function env(DB) {
  return { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB };
}

test("commit route ignores unrelated paths", async () => {
  assert.equal(await handleOwnerManualResumeCommitRoute(
    request({ path: "/health" }), env(dbMock()), access()
  ), null);
});

test("commit route authenticates owner before D1 access", async () => {
  for (const [identity, expected] of [[undefined, 401], [access("other@example.com"), 403]]) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeCommitRoute(
      request(), env(DB), identity
    );
    assert.equal(response.status, expected);
    assert.equal(DB.calls.length, 0);
  }
});

test("commit route allows only POST", async () => {
  const response = await handleOwnerManualResumeCommitRoute(
    request({ method: "GET" }), env(dbMock()), access()
  );
  assert.equal(response.status, 405);
});

test("commit route validates same-origin JSON and exact bounded body before D1 access", async () => {
  const cases = [
    { headers: { Origin: "https://attacker.example" }, status: 403 },
    { headers: { "Content-Type": "text/plain" }, status: 415 },
    { headers: { "Content-Type": "application/json; charset=utf-16" }, status: 415 },
    { body: { authorizationId: "short", taskId: 73 }, status: 400 },
    { body: { authorizationId: "manual-resume-auth-0001", taskId: 0 }, status: 400 },
    { body: { authorizationId: "manual-resume-auth-0001", taskId: 73, owner: true }, status: 400 },
    { body: "x".repeat(1100), status: 413 }
  ];
  for (const item of cases) {
    const DB = dbMock();
    const response = await handleOwnerManualResumeCommitRoute(
      request(item), env(DB), access()
    );
    assert.equal(response.status, item.status);
    assert.equal(DB.calls.length, 0);
  }
});

test("commit route fails closed when D1 is unavailable", async () => {
  const response = await handleOwnerManualResumeCommitRoute(
    request(), env(null), access()
  );
  assert.equal(response.status, 503);
});

test("main Worker forwards Cloudflare Access identity to the commit route", async () => {
  const DB = dbMock();
  const response = await worker.fetch(
    request({ body: { authorizationId: "manual-resume-auth-0001", taskId: 0 } }),
    env(DB),
    { access: access() }
  );
  assert.equal(response.status, 400);
  assert.equal(DB.calls.length, 0);
});

console.log("Owner manual resume commit route tests passed.");
