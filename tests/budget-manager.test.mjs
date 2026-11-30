
import test from "node:test";
import assert from "node:assert/strict";

import {
  reserveAIBudget,
  completeAIBudgetReservation,
  releaseAIBudgetReservation
} from "../src/ai/budget-manager.js";

function createDatabase({
  budgets = [],
  existingReservation = null,
  batchChanges = 1,
  updateChanges = 1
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

        async first() {
          calls.push({
            type: "first",
            sql,
            values: this.values
          });

          if (sql.includes("FROM ai_budget_reservations")) {
            return existingReservation;
          }

          return null;
        },

        async all() {
          calls.push({
            type: "all",
            sql,
            values: this.values
          });

          return { results: budgets };
        },

        async run() {
          calls.push({
            type: "run",
            sql,
            values: this.values
          });

          return {
            meta: { changes: updateChanges }
          };
        }
      };

      return statement;
    },

    async batch(statements) {
      calls.push({
        type: "batch",
        statements: statements.length
      });

      return statements.map(() => ({
        meta: { changes: batchChanges }
      }));
    }
  };

  return db;
}

test("fails closed when no active budget exists", async () => {
  const db = createDatabase();

  const result = await reserveAIBudget({
    db,
    requestKey: "no-budget-001",
    estimatedCostUsd: 0.01,
    projectId: 1
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reserved, false);
  assert.equal(result.reason, "no_active_budget");

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("rejects invalid estimated costs before reserving", async () => {
  const db = createDatabase();

  await assert.rejects(
    reserveAIBudget({
      db,
      requestKey: "invalid-cost-001",
      estimatedCostUsd: -1,
      projectId: 1
    }),
    /estimatedCostUsd/
  );

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("rejects duplicate request keys", async () => {
  const db = createDatabase({
    existingReservation: {
      id: 9,
      budget_id: 1,
      status: "reserved"
    }
  });

  const result = await reserveAIBudget({
    db,
    requestKey: "duplicate-001",
    estimatedCostUsd: 0.02,
    projectId: 1
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reason, "duplicate_request_key");

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("reserves against every applicable active budget", async () => {
  const db = createDatabase({
    budgets: [
      { id: 1, scope_type: "global", scope_id: 0 },
      { id: 2, scope_type: "project", scope_id: 1 }
    ],
    batchChanges: 1
  });

  const result = await reserveAIBudget({
    db,
    requestKey: "reserve-success-001",
    estimatedCostUsd: 0.05,
    projectId: 1
  });

  assert.equal(result.allowed, true);
  assert.equal(result.reserved, true);
  assert.equal(result.budgetsReserved, 2);

  const batchCall = db.calls.find(
    call => call.type === "batch"
  );

  assert.equal(batchCall.statements, 2);
});

test("reserves across global, project and character budgets", async () => {
  const db = createDatabase({
    budgets: [
      { id: 1, scope_type: "global", scope_id: 0 },
      { id: 2, scope_type: "project", scope_id: 1 },
      { id: 3, scope_type: "character", scope_id: 7 }
    ],
    batchChanges: 1
  });

  const result = await reserveAIBudget({
    db,
    requestKey: "three-scopes-001",
    estimatedCostUsd: 0.05,
    projectId: 1,
    characterId: 7
  });

  assert.equal(result.allowed, true);
  assert.equal(result.reserved, true);
  assert.equal(result.budgetsReserved, 3);

  const batchCall = db.calls.find(
    call => call.type === "batch"
  );

  assert.ok(batchCall);
  assert.equal(batchCall.statements, 3);
});

test("releases partial reservations when any budget rejects the request", async () => {
  const db = createDatabase({
    budgets: [
      { id: 1, scope_type: "global", scope_id: 0 },
      { id: 2, scope_type: "project", scope_id: 1 }
    ],
    batchChanges: 0,
    updateChanges: 1
  });

  const result = await reserveAIBudget({
    db,
    requestKey: "reserve-denied-001",
    estimatedCostUsd: 0.05,
    projectId: 1
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reserved, false);
  assert.equal(result.reason, "budget_limit_exceeded");
  assert.equal(result.partialReservationsReleased, 1);

  assert.ok(
    db.calls.some(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    )
  );
});

test("settles a reservation with actual cost", async () => {
  const db = createDatabase({
    updateChanges: 1
  });

  const result = await completeAIBudgetReservation({
    db,
    requestKey: "settle-001",
    actualCostUsd: 0.031
  });

  assert.equal(result.settled, true);
  assert.equal(result.actualCostUsd, 0.031);
  assert.equal(result.updated, 1);
});

test("releases an outstanding reservation", async () => {
  const db = createDatabase({
    updateChanges: 1
  });

  const result = await releaseAIBudgetReservation({
    db,
    requestKey: "release-001"
  });

  assert.equal(result.success, true);
  assert.equal(result.released, 1);
});

test("rejects a missing database binding", async () => {
  await assert.rejects(
    reserveAIBudget({
      db: null,
      requestKey: "missing-db-001",
      estimatedCostUsd: 0.01
    }),
    /database/
  );
});

console.log("All budget manager tests passed.");
