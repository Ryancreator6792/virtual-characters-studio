
import test from "node:test";
import assert from "node:assert/strict";

import {
  reserveAIBudget
} from "../src/ai/budget-manager.js";

function createBudgetLimitDatabase() {
  const reservations = [];
  const calls = [];

  const db = {
    reservations,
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
            values: this.values
          });

          return null;
        },

        async all() {
          calls.push({
            type: "all",
            values: this.values
          });

          return {
            results: [
              {
                id: 1,
                scope_type: "global",
                scope_id: 0,
                daily_limit_usd: 1,
                monthly_limit_usd: 1
              }
            ]
          };
        },

        async run() {
          calls.push({
            type: "run",
            values: this.values
          });

          const requestKey = this.values[0];
          let changes = 0;

          for (const reservation of reservations) {
            if (
              reservation.requestKey === requestKey &&
              reservation.status === "reserved"
            ) {
              reservation.status = "released";
              changes++;
            }
          }

          return {
            meta: {
              changes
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

      const statement = statements[0];
      const values = statement.values;

      const budgetId = values[0];
      const requestKey = values[1];
      const amount = values[5];

      const currentUsage = reservations
        .filter(
          item =>
            item.budgetId === budgetId &&
            item.status === "reserved"
        )
        .reduce(
          (total, item) => total + item.amount,
          0
        );

      if (currentUsage + amount > 1) {
        return statements.map(() => ({
          meta: {
            changes: 0
          }
        }));
      }

      reservations.push({
        budgetId,
        requestKey,
        amount,
        status: "reserved"
      });

      return statements.map(() => ({
        meta: {
          changes: 1
        }
      }));
    }
  };

  return db;
}

test(
  "prevents concurrent requests from exceeding the daily budget limit",
  async () => {
    const db = createBudgetLimitDatabase();

    const results = await Promise.all([
      reserveAIBudget({
        db,
        requestKey: "limit-test-request-001",
        estimatedCostUsd: 0.75
      }),

      reserveAIBudget({
        db,
        requestKey: "limit-test-request-002",
        estimatedCostUsd: 0.75
      })
    ]);

    const allowed = results.filter(
      result => result.allowed === true
    );

    const rejected = results.filter(
      result =>
        result.allowed === false &&
        result.reason === "budget_limit_exceeded"
    );

    assert.equal(allowed.length, 1);
    assert.equal(rejected.length, 1);

    assert.notEqual(
      rejected[0].cleanupFailed,
      true
    );

    const activeReservations = db.reservations.filter(
      item => item.status === "reserved"
    );

    const totalReserved = activeReservations.reduce(
      (total, item) => total + item.amount,
      0
    );

    assert.equal(activeReservations.length, 1);
    assert.ok(totalReserved <= 1);
  }
);

console.log(
  "Concurrent budget limit tests completed."
);
