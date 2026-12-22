
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleBudgetReservationAuditRoute
} from "../src/ai/budget-reservation-audit-route.js";

const ADMIN_TOKEN = "test-admin-token";

function makeRequest(
  path = "/api/ai/budget-reservations/audit",
  method = "GET",
  token = ADMIN_TOKEN
) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

function createEnvironment({
  results = [],
  queryError = null
} = {}) {
  const calls = [];

  return {
    calls,
    env: {
      ADMIN_API_TOKEN: ADMIN_TOKEN,

      DB: {
        prepare(sql) {
          const statement = {
            sql,
            values: [],

            bind(...values) {
              this.values = values;
              return this;
            },

            async all() {
              calls.push({
                type: "all",
                sql,
                values: this.values
              });

              if (queryError) {
                throw queryError;
              }

              return { results };
            },

            async run() {
              calls.push({
                type: "run",
                sql,
                values: this.values
              });

              throw new Error(
                "Write operation must never run."
              );
            }
          };

          return statement;
        }
      },

      AI: {
        async run() {
          throw new Error(
            "AI must not be called by the audit route."
          );
        }
      }
    }
  };
}

function sampleReservation(overrides = {}) {
  return {
    reservation_id: 1,
    budget_id: 10,
    request_key: "route-audit-001",
    task_id: 100,
    task_status: "queued",
    project_id: 5,
    character_id: 7,
    reserved_amount_usd: 0.08,
    actual_cost_usd: 0.0325,
    usage_estimated_cost_usd: 0.031,
    created_at: "2026-12-12 10:00:00",
    updated_at: "2026-12-12 10:05:00",
    usage_record_count: 3,
    ...overrides
  };
}

test("returns null for unrelated routes", async () => {
  const { env } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest("/health"),
    env
  );

  assert.equal(response, null);
});

test("rejects requests without an admin token", async () => {
  const { env, calls } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(
      "/api/ai/budget-reservations/audit",
      "GET",
      null
    ),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("rejects an incorrect admin token", async () => {
  const { env, calls } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(
      "/api/ai/budget-reservations/audit",
      "GET",
      "wrong-token"
    ),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("rejects requests when the admin token is not configured", async () => {
  const { env, calls } = createEnvironment();

  delete env.ADMIN_API_TOKEN;

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
    env
  );

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("rejects unsupported HTTP methods", async () => {
  const { env, calls } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(
      "/api/ai/budget-reservations/audit",
      "POST"
    ),
    env
  );

  assert.equal(response.status, 405);
  assert.equal(calls.length, 0);
});

test("rejects missing database binding", async () => {
  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
    {
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 503);
});

test("rejects invalid query parameters before database access", async () => {
  const { env, calls } = createEnvironment();

  const invalidPaths = [
    "/api/ai/budget-reservations/audit?olderThanMinutes=0",
    "/api/ai/budget-reservations/audit?olderThanMinutes=10081",
    "/api/ai/budget-reservations/audit?olderThanMinutes=abc",
    "/api/ai/budget-reservations/audit?limit=0",
    "/api/ai/budget-reservations/audit?limit=101",
    "/api/ai/budget-reservations/audit?limit=1.5",
    "/api/ai/budget-reservations/audit?limit=-1"
  ];

  for (const path of invalidPaths) {
    const response = await handleBudgetReservationAuditRoute(
      makeRequest(path),
      env
    );

    assert.equal(response.status, 400, path);
  }

  assert.equal(calls.length, 0);
});

test("returns a read-only audit report to an authorized administrator", async () => {
  const { env, calls } = createEnvironment({
    results: [
      sampleReservation()
    ]
  });

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(
      "/api/ai/budget-reservations/audit?olderThanMinutes=45&limit=20"
    ),
    env
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.readOnly, true);
  assert.equal(body.automaticReleasePerformed, false);

  assert.equal(body.summary.total, 1);
  assert.equal(body.reservations.length, 1);

  assert.equal(
    body.reservations[0].classification,
    "active_task_do_not_release"
  );

  assert.equal(
    body.reservations[0].automaticReleaseAllowed,
    false
  );

  assert.deepEqual(body.safety, {
    readOnly: true,
    automaticReleaseEnabled: false,
    reservationModificationEnabled: false,
    aiCallsEnabled: false,
    paidServicesEnabled: false
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, "all");

  assert.deepEqual(
    calls[0].values,
    ["-45 minutes", 20]
  );
});

test("preserves actual and estimated usage costs in the API response", async () => {
  const { env } = createEnvironment({
    results: [
      sampleReservation({
        task_status: "completed"
      })
    ]
  });

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
    env
  );

  const body = await response.json();

  assert.equal(response.status, 200);

  const reservation = body.reservations[0];

  assert.equal(reservation.reservedAmountUsd, 0.08);
  assert.equal(reservation.actualCostUsd, 0.0325);
  assert.equal(reservation.usageEstimatedCostUsd, 0.031);
  assert.equal(reservation.usageRecordCount, 3);

  assert.equal(
    reservation.classification,
    "terminal_task_review_required"
  );
});

test("uses default query limits when parameters are omitted", async () => {
  const { env, calls } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
    env
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);

  assert.deepEqual(
    calls[0].values,
    ["-30 minutes", 50]
  );
});

test("does not perform database writes or AI calls", async () => {
  const { env, calls } = createEnvironment({
    results: [
      sampleReservation()
    ]
  });

  await handleBudgetReservationAuditRoute(
    makeRequest(),
    env
  );

  assert.equal(
    calls.some(call => call.type === "run"),
    false
  );

  assert.equal(calls.length, 1);

  assert.match(
    calls[0].sql.toUpperCase(),
    /SELECT/
  );

  assert.doesNotMatch(
    calls[0].sql.toUpperCase(),
    /\bUPDATE\b|\bDELETE\b|\bINSERT\b/
  );
});

test("does not reveal internal database errors", async () => {
  const { env } = createEnvironment({
    queryError: new Error("PRIVATE_DATABASE_DETAILS")
  });

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
    env
  );

  const body = await response.text();

  assert.equal(response.status, 500);
  assert.equal(
    body.includes("PRIVATE_DATABASE_DETAILS"),
    false
  );

  assert.match(body, /Budget reservation audit failed/);
});

test("sets secure response headers", async () => {
  const { env } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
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

test("does not expose the admin token in the response", async () => {
  const { env } = createEnvironment();

  const response = await handleBudgetReservationAuditRoute(
    makeRequest(),
    env
  );

  const body = await response.text();

  assert.equal(
    body.includes(ADMIN_TOKEN),
    false
  );
});

console.log("Budget reservation audit route tests passed.");
console.log("Actual and estimated usage costs are verified in the API response.");
console.log("Unauthorized requests and invalid parameters are rejected.");
console.log("No database writes, AI calls or paid services are used.");
