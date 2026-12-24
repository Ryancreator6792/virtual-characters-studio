import test from "node:test";
import assert from "node:assert/strict";

import {
  handleOwnerOperationsDashboardRoute
} from "../src/agents/owner-operations-dashboard-route.js";
import {
  handleOwnerOperationsDashboardPageRoute
} from "../src/agents/owner-operations-dashboard-page.js";
import worker from "../src/entry.js";

const TOKEN = "owner-operations-test-token";

function makeRequest(path, method = "GET", token = TOKEN) {
  const headers = {};
  if (token !== null) headers.Authorization = "Bearer " + token;
  return new Request("https://example.com" + path, { method, headers });
}

function createEnv() {
  const metrics = {
    reads: 0,
    writes: 0,
    aiCalls: 0,
    queries: []
  };

  const DB = {
    prepare(sql) {
      metrics.reads += 1;
      metrics.queries.push(sql);
      return {
        bind() { return this; },
        async first() { return { ok: 1 }; },
        async all() { return { results: [] }; },
        async run() {
          metrics.writes += 1;
          throw new Error("Read-only dashboard attempted a database write.");
        }
      };
    }
  };

  return {
    metrics,
    env: {
      ADMIN_API_TOKEN: TOKEN,
      DB,
      AI: {
        async run() {
          metrics.aiCalls += 1;
          throw new Error("Dashboard must not invoke AI.");
        }
      }
    }
  };
}

test("API route ignores unrelated paths", async () => {
  const { env } = createEnv();
  assert.equal(
    await handleOwnerOperationsDashboardRoute(makeRequest("/health"), env),
    null
  );
});

test("API route rejects missing and incorrect admin tokens before database access", async () => {
  const { env, metrics } = createEnv();

  const missing = await handleOwnerOperationsDashboardRoute(
    makeRequest("/api/admin/owner-operations", "GET", null),
    env
  );
  const incorrect = await handleOwnerOperationsDashboardRoute(
    makeRequest("/api/admin/owner-operations", "GET", "wrong-token"),
    env
  );

  assert.equal(missing.status, 401);
  assert.equal(incorrect.status, 401);
  assert.equal(metrics.reads, 0);
});

test("API route allows GET only", async () => {
  const { env, metrics } = createEnv();
  const response = await handleOwnerOperationsDashboardRoute(
    makeRequest("/api/admin/owner-operations", "POST"),
    env
  );

  assert.equal(response.status, 405);
  assert.equal(metrics.reads, 0);
});

test("API route reports verified read-only operational sections", async () => {
  const { env, metrics } = createEnv();
  const response = await handleOwnerOperationsDashboardRoute(
    makeRequest("/api/admin/owner-operations"),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.sections.observer.status, "available");
  assert.equal(body.sections.observer.data.systemStatus, "healthy");
  assert.equal(body.sections.observer.data.operations.agentRegistry.total, 11);
  assert.equal(body.sections.queue.status, "available");
  assert.equal(body.sections.budget.status, "available");
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.databaseWrites, false);
  assert.equal(body.safety.taskExecution, false);
  assert.equal(body.safety.aiCalls, false);
  assert.equal(body.safety.paidServices, false);
  assert.equal(body.safety.budgetChanges, false);
  assert.equal(metrics.writes, 0);
  assert.equal(metrics.aiCalls, 0);
  assert.equal(metrics.reads, 4);
});

test("API route fails closed when the database binding is unavailable", async () => {
  const response = await handleOwnerOperationsDashboardRoute(
    makeRequest("/api/admin/owner-operations"),
    { ADMIN_API_TOKEN: TOKEN }
  );

  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "Operations database is unavailable.");
});

test("API response uses no-store and security headers", async () => {
  const { env } = createEnv();
  const response = await handleOwnerOperationsDashboardRoute(
    makeRequest("/api/admin/owner-operations"),
    env
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
});

test("page route serves an English owner operations dashboard without database access", async () => {
  let databaseCalls = 0;
  const response = await handleOwnerOperationsDashboardPageRoute(
    makeRequest("/owner-operations"),
    {
      DB: {
        prepare() {
          databaseCalls += 1;
          throw new Error("Page rendering must not access D1.");
        }
      }
    }
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /Owner Operations/);
  assert.match(html, /Agent Registry/);
  assert.match(html, /Task Queue/);
  assert.match(html, /AI Budget Overview/);
  assert.match(html, /Incidents & Findings/);
  assert.match(html, /\/api\/admin\/owner-operations/);
  assert.match(html, /ADMIN_API_TOKEN/);
  assert.doesNotMatch(html, /localStorage/);
  assert.equal(databaseCalls, 0);
});

test("page route rejects unsupported methods", async () => {
  const response = await handleOwnerOperationsDashboardPageRoute(
    makeRequest("/owner-operations", "POST")
  );
  assert.equal(response.status, 405);
});

test("main Worker serves the owner operations dashboard", async () => {
  const response = await worker.fetch(
    makeRequest("/owner-operations"),
    {},
    {}
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /Owner Operations/);
  assert.match(html, /ADMIN_API_TOKEN/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
});

console.log("Owner Operations Dashboard tests passed.");
