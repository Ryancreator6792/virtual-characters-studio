
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";
const AUDIT_PATH = "/api/ai/budget-reservations/audit";

function createRequest(
  path = AUDIT_PATH,
  method = "GET",
  token = TOKEN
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

function createTestDatabase({
  rows = null
} = {}) {
  const calls = [];

  const db = {
    calls,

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

          return {
            results: rows ?? [
              {
                reservation_id: 41,
                budget_id: 10,
                request_key: "entry-audit-test-001",
                task_id: 100,
                task_status: "queued",
                project_id: 5,
                character_id: 7,
                reserved_amount_usd: 0.05,
                created_at: "2026-12-12 10:00:00",
                updated_at: "2026-12-12 10:05:00",
                usage_record_count: 0,
                usage_cost_record_count: 0,
                usage_estimated_cost_usd: 0
              }
            ]
          };
        },

        async run() {
          calls.push({
            type: "run",
            sql,
            values: this.values
          });

          throw new Error(
            "Database writes are forbidden in this test."
          );
        }
      };

      return statement;
    }
  };

  return db;
}

test("main Worker routes budget audit requests", async () => {
  const response = await worker.fetch(
    createRequest(AUDIT_PATH, "GET", null),
    {},
    {}
  );

  assert.equal(response.status, 401);

  const body = await response.json();
  assert.equal(body.error, "Unauthorized.");
});

test("main Worker rejects an incorrect audit token", async () => {
  const response = await worker.fetch(
    createRequest(AUDIT_PATH, "GET", "wrong-token"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 401);

  const body = await response.json();
  assert.equal(body.error, "Unauthorized.");
});

test("main Worker enforces GET for budget audit requests", async () => {
  const response = await worker.fetch(
    createRequest(AUDIT_PATH, "POST"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 405);

  const body = await response.json();
  assert.equal(body.error, "Method not allowed.");
});

test("main Worker reaches audit database validation", async () => {
  const response = await worker.fetch(
    createRequest(),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 503);

  const body = await response.json();
  assert.equal(body.error, "Database is unavailable.");
});

test("main Worker returns a successful read-only audit report", async () => {
  const DB = createTestDatabase();

  const response = await worker.fetch(
    createRequest(
      `${AUDIT_PATH}?olderThanMinutes=45&limit=20`
    ),
    {
      ADMIN_API_TOKEN: TOKEN,
      DB,
      AI: {
        async run() {
          throw new Error(
            "AI calls are forbidden in this test."
          );
        }
      }
    },
    {}
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.readOnly, true);
  assert.equal(body.automaticReleasePerformed, false);

  assert.equal(body.summary.total, 1);
  assert.equal(body.summary.activeTasks, 1);

  assert.equal(body.reservations[0].reservationId, 41);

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

  assert.equal(DB.calls.length, 1);
  assert.equal(DB.calls[0].type, "all");

  assert.deepEqual(
    DB.calls[0].values,
    ["-45 minutes", 20]
  );

  assert.equal(
    DB.calls.some(call => call.type === "run"),
    false
  );
});

test("main Worker exposes incomplete usage estimates safely", async () => {
  const DB = createTestDatabase({
    rows: [
      {
        reservation_id: 42,
        budget_id: 10,
        request_key: "entry-audit-incomplete-001",
        task_id: 101,
        task_status: "completed",
        project_id: 5,
        character_id: 7,
        reserved_amount_usd: 0.05,
        actual_cost_usd: 0.06,
        created_at: "2026-12-12 10:00:00",
        updated_at: "2026-12-12 10:05:00",
        usage_record_count: 3,
        usage_cost_record_count: 2,
        usage_estimated_cost_usd: 0.05
      }
    ]
  });

  const response = await worker.fetch(
    createRequest(),
    {
      ADMIN_API_TOKEN: TOKEN,
      DB,
      AI: {
        async run() {
          throw new Error(
            "AI calls are forbidden in this test."
          );
        }
      }
    },
    {}
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.readOnly, true);

  const reservation = body.reservations[0];

  assert.equal(reservation.usageRecordCount, 3);
  assert.equal(reservation.usageCostRecordCount, 2);
  assert.equal(reservation.actualCostUsd, 0.06);

  assert.equal(
    reservation.reservationEstimateStatus,
    "usage_cost_incomplete"
  );

  assert.equal(
    reservation.reservationEstimateDifferenceUsd,
    null
  );

  assert.equal(body.summary.estimateIncomplete, 1);
  assert.equal(body.summary.estimateMatches, 0);
  assert.equal(body.summary.estimateMismatches, 0);

  assert.equal(body.automaticReleasePerformed, false);

  assert.equal(
    DB.calls.some(call => call.type === "run"),
    false
  );
});

test("main Worker leaves unrelated routes untouched", async () => {
  const response = await worker.fetch(
    createRequest("/health"),
    {},
    {}
  );

  assert.equal(response.status, 200);

  const body = await response.json();
  assert.equal(body.status, "healthy");
});

console.log("Budget Reservation Audit Worker Integration Tests passed.");
console.log("Authorized success path verified through the main Worker.");
console.log("Incomplete usage estimates are safely reported.");
console.log("No database writes, AI calls or paid services were used.");
