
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

function createVerificationFailureDatabase() {
  const calls = [];
  let firstCallCount = 0;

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
          firstCallCount++;

          calls.push({
            type: "first",
            callNumber: firstCallCount,
            values: this.values
          });

          if (firstCallCount === 1) {
            return null;
          }

          throw new Error(
            "Simulated duplicate verification failure"
          );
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

      throw new Error(
        "UNIQUE constraint failed: budget_id, request_key"
      );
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

test(
  "preserves the original transaction error when duplicate verification also fails",
  async () => {
    const db = createVerificationFailureDatabase();

    await assert.rejects(
      reserveAIBudget({
        db,
        requestKey: "verification-failure-001",
        estimatedCostUsd: 0.05
      }),
      error => {
        assert.match(
          error.message,
          /Budget reservation transaction failed/
        );

        assert.match(
          error.message,
          /UNIQUE constraint failed: budget_id, request_key/
        );

        assert.doesNotMatch(
          error.message,
          /Simulated duplicate verification failure/
        );

        return true;
      }
    );

    assert.equal(
      db.calls.filter(
        call => call.type === "first"
      ).length,
      2
    );

    assert.equal(
      db.calls.filter(
        call => call.type === "batch"
      ).length,
      1
    );
  }
);

console.log(
  "Budget reservation concurrency tests completed."
);
