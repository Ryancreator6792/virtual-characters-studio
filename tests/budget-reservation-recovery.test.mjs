
import test from "node:test";
import assert from "node:assert/strict";

import {
  reserveAIBudget,
  releaseAIBudgetReservation
} from "../src/ai/budget-manager.js";

function createDatabase() {
  const calls = [];
  let cleanupAttempts = 0;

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

        async first() {
          calls.push({
            type: "first",
            sql,
            values: this.values
          });

          return null;
        },

        async all() {
          calls.push({
            type: "all",
            sql,
            values: this.values
          });

          return {
            results: [
              {
                id: 1,
                scope_type: "global",
                scope_id: 0
              },
              {
                id: 2,
                scope_type: "project",
                scope_id: 10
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

          if (
            sql.includes("UPDATE ai_budget_reservations") &&
            sql.includes("status = 'released'")
          ) {
            cleanupAttempts += 1;

            if (cleanupAttempts === 1) {
              throw new Error(
                "Simulated reservation cleanup failure"
              );
            }

            return {
              meta: {
                changes: 1
              }
            };
          }

          return {
            meta: {
              changes: 0
            }
          };
        }
      };

      return statement;
    },

    async batch(statements) {
      calls.push({
        type: "batch",
        count: statements.length
      });

      return [
        { meta: { changes: 1 } },
        { meta: { changes: 0 } }
      ];
    }
  };

  return db;
}

test(
  "reports failed partial reservation cleanup and allows a later recovery",
  async () => {
    const db = createDatabase();

    const requestKey = "partial-reservation-recovery-001";

    const reservation = await reserveAIBudget({
      db,
      requestKey,
      estimatedCostUsd: 0.05,
      projectId: 10
    });

    assert.equal(reservation.allowed, false);
    assert.equal(reservation.reserved, false);
    assert.equal(
      reservation.reason,
      "budget_limit_exceeded"
    );
    assert.equal(reservation.cleanupFailed, true);
    assert.match(
      reservation.cleanupError,
      /Simulated reservation cleanup failure/
    );

    const batchCall = db.calls.find(
      call => call.type === "batch"
    );

    assert.ok(batchCall);
    assert.equal(batchCall.count, 2);

    const cleanupCallsBeforeRetry = db.calls.filter(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.equal(cleanupCallsBeforeRetry.length, 1);

    const recovery = await releaseAIBudgetReservation({
      db,
      requestKey
    });

    assert.equal(recovery.success, true);
    assert.equal(recovery.released, 1);

    const cleanupCallsAfterRetry = db.calls.filter(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.equal(cleanupCallsAfterRetry.length, 2);

    assert.equal(
      cleanupCallsAfterRetry[1].values[0],
      requestKey
    );
  }
);

console.log(
  "Budget reservation recovery tests completed."
);
