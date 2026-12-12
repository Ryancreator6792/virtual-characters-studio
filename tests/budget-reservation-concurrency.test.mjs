
import test from "node:test";
import assert from "node:assert/strict";

import {
  reserveAIBudget
} from "../src/ai/budget-manager.js";

function createConcurrentDatabase() {
  const committedRequestKeys = new Set();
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

        async first() {
          calls.push({
            type: "first",
            values: this.values
          });

          const requestKey = this.values[0];

          if (committedRequestKeys.has(requestKey)) {
            return {
              id: 1,
              budget_id: 1,
              status: "reserved"
            };
          }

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
                scope_id: 0
              }
            ]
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

      const requestKey = statements[0].values[1];

      if (committedRequestKeys.has(requestKey)) {
        throw new Error(
          "UNIQUE constraint failed: budget_id, request_key"
        );
      }

      committedRequestKeys.add(requestKey);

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
  "returns a duplicate request result when concurrent requests use the same key",
  async () => {
    const db = createConcurrentDatabase();

    const request = {
      db,
      requestKey: "concurrent-reservation-001",
      estimatedCostUsd: 0.05
    };

    const results = await Promise.all([
      reserveAIBudget(request),
      reserveAIBudget(request)
    ]);

    const successful = results.filter(
      result => result.allowed === true
    );

    const duplicates = results.filter(
      result =>
        result.allowed === false &&
        result.reserved === false &&
        result.reason === "duplicate_request_key"
    );

    assert.equal(successful.length, 1);
    assert.equal(duplicates.length, 1);

    assert.equal(
      results.some(result => result === undefined),
      false
    );

    assert.equal(
      db.calls.filter(
        call => call.type === "batch"
      ).length,
      2
    );
  }
);

console.log(
  "Budget reservation concurrency tests completed."
);
