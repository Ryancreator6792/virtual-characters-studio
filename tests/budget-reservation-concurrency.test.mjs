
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

function createMultiBudgetConcurrentDatabase() {
  const reservations = [];
  const calls = [];

  const budgets = [
    {
      id: 1,
      scope_type: "global",
      scope_id: 0
    },
    {
      id: 2,
      scope_type: "project",
      scope_id: 10
    },
    {
      id: 3,
      scope_type: "character",
      scope_id: 20
    }
  ];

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

          const requestKey = this.values[0];

          const existing = reservations.find(
            item => item.requestKey === requestKey
          );

          if (!existing) {
            return null;
          }

          return {
            id: 1,
            budget_id: existing.budgetId,
            status: existing.status
          };
        },

        async all() {
          calls.push({
            type: "all",
            values: this.values
          });

          return {
            results: budgets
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

      // Simulate an atomic database transaction:
      // reject the whole batch before writing any row.
      if (
        reservations.some(
          item => item.requestKey === requestKey
        )
      ) {
        throw new Error(
          "UNIQUE constraint failed: budget_id, request_key"
        );
      }

      const pendingReservations = statements.map(
        statement => ({
          budgetId: statement.values[0],
          requestKey: statement.values[1],
          status: "reserved"
        })
      );

      reservations.push(...pendingReservations);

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

test(
  "creates only one complete set of reservations when concurrent requests target three budget scopes",
  async () => {
    const db = createMultiBudgetConcurrentDatabase();

    const request = {
      db,
      requestKey: "multi-scope-concurrency-001",
      estimatedCostUsd: 0.05,
      projectId: 10,
      characterId: 20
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
      successful[0].budgetsReserved,
      3
    );

    assert.equal(
      db.reservations.length,
      3
    );

    assert.deepEqual(
      db.reservations
        .map(item => item.budgetId)
        .sort((a, b) => a - b),
      [1, 2, 3]
    );

    assert.ok(
      db.reservations.every(
        item =>
          item.requestKey ===
            "multi-scope-concurrency-001" &&
          item.status === "reserved"
      )
    );

    assert.equal(
      db.calls.filter(
        call =>
          call.type === "batch" &&
          call.count === 3
      ).length,
      2
    );
  }
);

console.log(
  "Budget reservation concurrency tests completed."
);
