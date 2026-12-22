
import test from "node:test";
import assert from "node:assert/strict";

import {
  listStaleAIBudgetReservations
} from "../src/ai/budget-reservation-audit.js";

function createDatabase({
  results = [],
  queryError = null,
  invalidResult = false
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

          if (queryError) throw queryError;
          if (invalidResult) return { results: null };

          return { results };
        },

        async run() {
          calls.push({
            type: "run",
            sql,
            values: this.values
          });

          throw new Error(
            "Write operations are not allowed in this test."
          );
        }
      };

      return statement;
    }
  };

  return db;
}

function reservationRow({
  reservationId = 1,
  budgetId = 10,
  requestKey = "audit-request-001",
  taskId = 100,
  taskStatus = "queued",
  projectId = 5,
  characterId = 7,
  reservedAmountUsd = 0.05,
  actualCostUsd = null,
  usageRecordCount = 0,
  usageCostRecordCount = usageRecordCount,
  usageEstimatedCostUsd = 0
} = {}) {
  return {
    reservation_id: reservationId,
    budget_id: budgetId,
    request_key: requestKey,
    task_id: taskId,
    task_status: taskStatus,
    project_id: projectId,
    character_id: characterId,
    reserved_amount_usd: reservedAmountUsd,
    actual_cost_usd: actualCostUsd,
    usage_record_count: usageRecordCount,
    usage_cost_record_count: usageCostRecordCount,
    usage_estimated_cost_usd: usageEstimatedCostUsd,
    created_at: "2026-12-12 10:00:00",
    updated_at: "2026-12-12 10:05:00"
  };
}

test("reports active tasks without allowing automatic release", async () => {
  const db = createDatabase({
    results: [
      reservationRow({ taskStatus: "queued" }),
      reservationRow({
        reservationId: 2,
        requestKey: "audit-request-002",
        taskId: 101,
        taskStatus: "processing"
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });

  assert.equal(result.success, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.automaticReleasePerformed, false);
  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.activeTasks, 2);
  assert.equal(result.summary.notCompared, 2);

  for (const reservation of result.reservations) {
    assert.equal(
      reservation.classification,
      "active_task_do_not_release"
    );
    assert.equal(
      reservation.reservationEstimateStatus,
      "not_compared"
    );
    assert.equal(reservation.automaticReleaseAllowed, false);
  }

  assert.equal(
    db.calls.some(call => call.type === "run"),
    false
  );
});

test("recognizes matching reservation and usage estimates", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "completed",
        reservedAmountUsd: 0.031,
        actualCostUsd: 0.0325,
        usageRecordCount: 3,
        usageCostRecordCount: 3,
        usageEstimatedCostUsd: 0.031
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });
  const reservation = result.reservations[0];

  assert.equal(reservation.reservedAmountUsd, 0.031);
  assert.equal(reservation.actualCostUsd, 0.0325);
  assert.equal(reservation.usageEstimatedCostUsd, 0.031);
  assert.equal(reservation.usageRecordCount, 3);
  assert.equal(reservation.usageCostRecordCount, 3);

  assert.equal(
    reservation.reservationEstimateStatus,
    "reservation_matches_usage_estimate"
  );

  assert.equal(
    reservation.reservationEstimateDifferenceUsd,
    0
  );

  assert.equal(result.summary.estimateMatches, 1);
  assert.equal(result.summary.estimateMismatches, 0);
});

test("detects when the reserved estimate exceeds usage estimate", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "completed",
        reservedAmountUsd: 0.08,
        usageRecordCount: 2,
        usageCostRecordCount: 2,
        usageEstimatedCostUsd: 0.03
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });
  const reservation = result.reservations[0];

  assert.equal(
    reservation.reservationEstimateStatus,
    "reservation_differs_from_usage_estimate"
  );

  assert.equal(
    reservation.reservationEstimateDifferenceUsd,
    0.05
  );

  assert.equal(result.summary.estimateMismatches, 1);
});

test("detects when usage estimate exceeds reserved amount", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "failed",
        reservedAmountUsd: 0.02,
        usageRecordCount: 2,
        usageCostRecordCount: 2,
        usageEstimatedCostUsd: 0.05
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });
  const reservation = result.reservations[0];

  assert.equal(
    reservation.reservationEstimateStatus,
    "reservation_differs_from_usage_estimate"
  );

  assert.equal(
    reservation.reservationEstimateDifferenceUsd,
    -0.03
  );
});

test("does not compare terminal tasks without usage records", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "completed",
        usageRecordCount: 0,
        usageCostRecordCount: 0
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });

  assert.equal(
    result.reservations[0].reservationEstimateStatus,
    "no_usage_records"
  );

  assert.equal(result.summary.noUsageRecords, 1);
});

test("does not compare when usage cost estimates are unavailable", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "completed",
        usageRecordCount: 2,
        usageCostRecordCount: 0,
        usageEstimatedCostUsd: 0
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });

  assert.equal(
    result.reservations[0].reservationEstimateStatus,
    "usage_cost_unavailable"
  );

  assert.equal(result.summary.estimateUnavailable, 1);
});

test("does not compare incomplete usage cost estimates", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "completed",
        reservedAmountUsd: 0.05,
        usageRecordCount: 3,
        usageCostRecordCount: 2,
        usageEstimatedCostUsd: 0.05
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });
  const reservation = result.reservations[0];

  assert.equal(reservation.usageRecordCount, 3);
  assert.equal(reservation.usageCostRecordCount, 2);

  assert.equal(
    reservation.reservationEstimateStatus,
    "usage_cost_incomplete"
  );

  assert.equal(
    reservation.reservationEstimateDifferenceUsd,
    null
  );

  assert.equal(result.summary.estimateIncomplete, 1);
  assert.equal(result.summary.estimateMatches, 0);
  assert.equal(result.summary.estimateMismatches, 0);
});

test("keeps actual cost separate from reservation estimate comparison", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskStatus: "completed",
        reservedAmountUsd: 0.04,
        actualCostUsd: 0.09,
        usageRecordCount: 1,
        usageCostRecordCount: 1,
        usageEstimatedCostUsd: 0.04
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });
  const reservation = result.reservations[0];

  assert.equal(reservation.actualCostUsd, 0.09);

  assert.equal(
    reservation.reservationEstimateStatus,
    "reservation_matches_usage_estimate"
  );

  assert.equal(
    reservation.reservationEstimateDifferenceUsd,
    0
  );
});

test("marks reservations without a task for manual review", async () => {
  const db = createDatabase({
    results: [
      reservationRow({
        taskId: null,
        taskStatus: null
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });

  assert.equal(result.summary.missingTasks, 1);

  assert.equal(
    result.reservations[0].classification,
    "manual_review_missing_task"
  );

  assert.equal(
    result.reservations[0].reservationEstimateStatus,
    "not_compared"
  );
});

test("marks unknown task states for manual review", async () => {
  const db = createDatabase({
    results: [
      reservationRow({ taskStatus: "paused" })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });

  assert.equal(result.summary.unknownTaskStates, 1);

  assert.equal(
    result.reservations[0].classification,
    "manual_review_unknown_task_status"
  );

  assert.equal(
    result.reservations[0].reservationEstimateStatus,
    "not_compared"
  );
});

test("uses safe age and result limits", async () => {
  const db = createDatabase();

  await listStaleAIBudgetReservations({
    db,
    olderThanMinutes: 45,
    limit: 20
  });

  assert.equal(db.calls.length, 1);

  assert.deepEqual(
    db.calls[0].values,
    ["-45 minutes", 20]
  );
});

test("rejects invalid age and limit before querying", async () => {
  const db = createDatabase();

  await assert.rejects(
    listStaleAIBudgetReservations({
      db,
      olderThanMinutes: 0
    }),
    /olderThanMinutes/
  );

  await assert.rejects(
    listStaleAIBudgetReservations({
      db,
      olderThanMinutes: 10081
    }),
    /olderThanMinutes/
  );

  await assert.rejects(
    listStaleAIBudgetReservations({
      db,
      limit: 0
    }),
    /limit/
  );

  await assert.rejects(
    listStaleAIBudgetReservations({
      db,
      limit: 101
    }),
    /limit/
  );

  assert.equal(db.calls.length, 0);
});

test("rejects a missing database binding", async () => {
  await assert.rejects(
    listStaleAIBudgetReservations({ db: null }),
    /database/
  );
});

test("uses read-only SQL and filters invalid rows", async () => {
  const db = createDatabase({
    results: [
      reservationRow(),
      reservationRow({
        reservationId: null,
        requestKey: "invalid-reservation"
      }),
      reservationRow({
        reservationId: 3,
        budgetId: null,
        requestKey: "invalid-budget"
      }),
      reservationRow({
        reservationId: 4,
        requestKey: "invalid-cost",
        reservedAmountUsd: -1
      })
    ]
  });

  const result = await listStaleAIBudgetReservations({ db });

  assert.equal(result.reservations.length, 1);
  assert.equal(result.summary.total, 1);

  const query = db.calls[0].sql.toUpperCase();

  assert.match(query, /SELECT/);
  assert.match(query, /LEFT JOIN AGENT_TASKS/);
  assert.match(query, /LEFT JOIN AI_USAGE/);
  assert.match(query, /COUNT\(U\.ESTIMATED_COST_USD\)/);
  assert.match(query, /SUM\(U\.ESTIMATED_COST_USD\)/);
  assert.match(query, /R\.STATUS = 'RESERVED'/);

  assert.doesNotMatch(query, /\bUPDATE\b/);
  assert.doesNotMatch(query, /\bDELETE\b/);
  assert.doesNotMatch(query, /\bINSERT\b/);

  assert.equal(
    db.calls.some(call => call.type === "run"),
    false
  );
});

test("reports database query failures clearly", async () => {
  const db = createDatabase({
    queryError: new Error("Database unavailable")
  });

  await assert.rejects(
    listStaleAIBudgetReservations({ db }),
    /Stale budget reservation audit failed: Database unavailable/
  );
});

test("rejects malformed database query results", async () => {
  const db = createDatabase({
    invalidResult: true
  });

  await assert.rejects(
    listStaleAIBudgetReservations({ db }),
    /Invalid stale budget reservation query result/
  );
});

console.log("Budget reservation audit tests passed.");
console.log("Estimate comparison and read-only behavior verified.");
