
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleObserverRoute
} from "../src/agents/observer-route.js";

const ADMIN_TOKEN = "test-admin-token";

function makeRequest(path, method = "GET", token = ADMIN_TOKEN) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

function createHealthyEnv() {
  const queries = [];
  let aiCallCount = 0;

  return {
    metrics: {
      get databaseQueryCount() {
        return queries.length;
      },
      get queries() {
        return [...queries];
      },
      get aiCallCount() {
        return aiCallCount;
      }
    },
    env: {
      ADMIN_API_TOKEN: ADMIN_TOKEN,
      DB: {
        prepare(sql) {
          queries.push(sql);

          return {
            async first() {
              return { ok: 1 };
            },
            async all() {
              return { results: [] };
            }
          };
        }
      },
      AI: {
        async run() {
          aiCallCount += 1;
          throw new Error("AI must not be called.");
        }
      }
    }
  };
}

test("returns null for unrelated routes", async () => {
  const response = await handleObserverRoute(
    makeRequest("/health"),
    { ADMIN_API_TOKEN: ADMIN_TOKEN }
  );

  assert.equal(response, null);
});

test("rejects requests without authorization", async () => {
  const { env } = createHealthyEnv();

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer", "GET", null),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects an incorrect admin token", async () => {
  const { env } = createHealthyEnv();

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer", "GET", "wrong-token"),
    env
  );

  assert.equal(response.status, 401);
});

test("rejects authorization when admin token is not configured", async () => {
  const response = await handleObserverRoute(
    makeRequest("/api/system/observer"),
    {}
  );

  assert.equal(response.status, 401);
});

test("rejects unsupported HTTP methods", async () => {
  const { env } = createHealthyEnv();

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer", "POST"),
    env
  );

  assert.equal(response.status, 405);
});

test("returns a report to an authorized administrator", async () => {
  const { env, metrics } = createHealthyEnv();

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer"),
    env
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.report.observer, "system_observer");
  assert.equal(body.report.mode, "read_only");
  assert.equal(body.report.systemStatus, "healthy");

  assert.equal(metrics.databaseQueryCount, 2);
  assert.equal(metrics.queries[0], "SELECT 1 AS ok");
  assert.match(metrics.queries[1], /FROM agent_tasks/);
  assert.match(metrics.queries[1], /GROUP BY status, agent_role/);
  assert.equal(metrics.aiCallCount, 0);

  assert.ok(body.report.operations.agentPerformance);
  assert.equal(body.report.operations.agentPerformance.agentCount, 0);
});

test("sets security and no-store response headers", async () => {
  const { env } = createHealthyEnv();

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer"),
    env
  );

  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );

  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );

  assert.match(
    response.headers.get("Content-Type"),
    /application\/json/
  );
});

test("does not reveal database error details", async () => {
  const env = {
    ADMIN_API_TOKEN: ADMIN_TOKEN,
    DB: {
      prepare() {
        return {
          async first() {
            throw new Error("PRIVATE_DATABASE_DETAILS");
          }
        };
      }
    },
    AI: {
      async run() {}
    }
  };

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer"),
    env
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.report.systemStatus, "unhealthy");

  assert.equal(
    JSON.stringify(body).includes("PRIVATE_DATABASE_DETAILS"),
    false
  );
});

test("does not expose the admin token in the response", async () => {
  const { env } = createHealthyEnv();

  const response = await handleObserverRoute(
    makeRequest("/api/system/observer"),
    env
  );

  const bodyText = await response.text();

  assert.equal(bodyText.includes(ADMIN_TOKEN), false);
});

console.log("System Observer route security tests passed.");
console.log("Unauthorized requests are rejected.");
console.log("Task queue and performance inspection are read-only.");
console.log("No AI model invocation or data modification.");
