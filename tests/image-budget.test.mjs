
import test from "node:test";
import assert from "node:assert/strict";

import {
  reserveImageJobBudget,
  settleImageJobBudget,
  releaseImageJobBudget
} from "../src/ai/image-budget.js";

function createDatabase({
  character = {
    id: 7,
    project_id: 3
  },
  budgets = [
    { id: 1, scope_type: "global", scope_id: 0 },
    { id: 2, scope_type: "project", scope_id: 3 },
    { id: 3, scope_type: "character", scope_id: 7 }
  ],
  existingReservation = null,
  existingReservations = null,
  batchChanges = 1,
  updateChanges = 1
} = {}) {
  const calls = [];
  const reservationRows = existingReservations ??
    (existingReservation ? [existingReservation] : []);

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

          if (sql.includes("FROM characters")) {
            return character;
          }

          if (sql.includes("FROM ai_budget_reservations")) {
            return reservationRows[0] ?? null;
          }

          return null;
        },

        async all() {
          calls.push({
            type: "all",
            sql,
            values: this.values
          });

          if (sql.includes("FROM ai_budget_reservations r")) {
            return {
              results: reservationRows
            };
          }

          return {
            results: budgets
          };
        },

        async run() {
          calls.push({
            type: "run",
            sql,
            values: this.values
          });

          return {
            meta: {
              changes: updateChanges
            }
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
        meta: {
          changes: batchChanges
        }
      }));
    }
  };

  return db;
}

function createEnvironment(overrides = {}) {
  return {
    DB: createDatabase(),
    IMAGE_MAX_COST_USD: "0.05",
    ...overrides
  };
}

function createJob(overrides = {}) {
  return {
    id: 12,
    characterId: 7,
    ...overrides
  };
}

test("reserves image budget across global, project and character scopes", async () => {
  const db = createDatabase();
  const env = createEnvironment({ DB: db });

  const result = await reserveImageJobBudget({
    env,
    job: createJob(),
    attempt: 1
  });

  assert.equal(result.allowed, true);
  assert.equal(result.reserved, true);
  assert.equal(result.projectId, 3);
  assert.equal(result.characterId, 7);
  assert.equal(result.requestKey, "image-job-12-attempt-1");
  assert.equal(result.estimatedCostUsd, 0.05);
  assert.equal(result.reservedAmountUsd, 0.05);
  assert.equal(result.budgetsReserved, 3);

  const characterLookup = db.calls.find(
    call => call.sql?.includes("FROM characters")
  );

  assert.ok(characterLookup);
  assert.deepEqual(characterLookup.values, [7]);

  const batch = db.calls.find(
    call => call.type === "batch"
  );

  assert.ok(batch);
  assert.equal(batch.statements, 3);
});

test("recovers a complete active reservation after a duplicate request key", async () => {
  const budgets = [
    { id: 1, scope_type: "global", scope_id: 0, enabled: 1 },
    { id: 2, scope_type: "project", scope_id: 3, enabled: 1 },
    { id: 3, scope_type: "character", scope_id: 7, enabled: 1 }
  ];

  const existingReservations = budgets.map(budget => ({
    budget_id: budget.id,
    project_id: 3,
    character_id: 7,
    reserved_amount_usd: 0.05,
    status: "reserved",
    enabled: 1
  }));

  const db = createDatabase({
    budgets,
    existingReservations
  });

  const result = await reserveImageJobBudget({
    env: createEnvironment({ DB: db }),
    job: createJob(),
    attempt: 1
  });

  assert.equal(result.allowed, true);
  assert.equal(result.reserved, true);
  assert.equal(result.reused, true);
  assert.equal(result.reservedAmountUsd, 0.05);
  assert.equal(result.budgetsReserved, 3);
  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("does not reuse a duplicate reservation if any scope is no longer reserved", async () => {
  const budgets = [
    { id: 1, scope_type: "global", scope_id: 0, enabled: 1 },
    { id: 2, scope_type: "project", scope_id: 3, enabled: 1 },
    { id: 3, scope_type: "character", scope_id: 7, enabled: 1 }
  ];

  const existingReservations = budgets.map((budget, index) => ({
    budget_id: budget.id,
    project_id: 3,
    character_id: 7,
    reserved_amount_usd: 0.05,
    status: index === 2 ? "completed" : "reserved",
    enabled: 1
  }));

  const db = createDatabase({
    budgets,
    existingReservations
  });

  const result = await reserveImageJobBudget({
    env: createEnvironment({ DB: db }),
    job: createJob(),
    attempt: 1
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reserved, false);
  assert.equal(result.reason, "duplicate_request_key");
  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("uses a different request key for each attempt", async () => {
  const firstDb = createDatabase();
  const secondDb = createDatabase();

  const first = await reserveImageJobBudget({
    env: createEnvironment({ DB: firstDb }),
    job: createJob(),
    attempt: 1
  });

  const second = await reserveImageJobBudget({
    env: createEnvironment({ DB: secondDb }),
    job: createJob(),
    attempt: 2
  });

  assert.equal(first.requestKey, "image-job-12-attempt-1");
  assert.equal(second.requestKey, "image-job-12-attempt-2");
  assert.notEqual(first.requestKey, second.requestKey);
});

test("blocks when the character does not exist", async () => {
  const db = createDatabase({
    character: null
  });

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({ DB: db }),
      job: createJob(),
      attempt: 1
    }),
    /character not found/
  );

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("blocks when the character has an invalid project ID", async () => {
  const db = createDatabase({
    character: {
      id: 7,
      project_id: null
    }
  });

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({ DB: db }),
      job: createJob(),
      attempt: 1
    }),
    /character\.project_id/
  );

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("blocks when the image cost ceiling is missing", async () => {
  const db = createDatabase();

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({
        DB: db,
        IMAGE_MAX_COST_USD: undefined
      }),
      job: createJob(),
      attempt: 1
    }),
    /IMAGE_MAX_COST_USD/
  );

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("blocks when the image cost ceiling is invalid", async () => {
  const db = createDatabase();

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({
        DB: db,
        IMAGE_MAX_COST_USD: "-0.10"
      }),
      job: createJob(),
      attempt: 1
    }),
    /positive USD amount/
  );

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("blocks when budget reservation is denied", async () => {
  const db = createDatabase({
    budgets: []
  });

  const result = await reserveImageJobBudget({
    env: createEnvironment({ DB: db }),
    job: createJob(),
    attempt: 1
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reserved, false);
  assert.equal(result.reason, "no_active_budget");

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("rejects invalid image job identifiers", async () => {
  const db = createDatabase();

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({ DB: db }),
      job: createJob({ id: 0 }),
      attempt: 1
    }),
    /job\.id/
  );

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({ DB: db }),
      job: createJob({ characterId: -1 }),
      attempt: 1
    }),
    /job\.characterId/
  );

  await assert.rejects(
    reserveImageJobBudget({
      env: createEnvironment({ DB: db }),
      job: createJob(),
      attempt: 0
    }),
    /attempt/
  );

  assert.equal(
    db.calls.some(call => call.type === "batch"),
    false
  );
});

test("settles the full reserved image cost", async () => {
  const db = createDatabase();

  const result = await settleImageJobBudget({
    db,
    requestKey: "image-job-12-attempt-1",
    reservedAmountUsd: 0.05
  });

  assert.equal(result.settled, true);
  assert.equal(result.actualCostUsd, 0.05);
  assert.equal(result.updated, 1);

  const update = db.calls.find(
    call =>
      call.type === "run" &&
      call.sql.includes("actual_cost_usd")
  );

  assert.ok(update);
  assert.deepEqual(
    update.values,
    [0.05, "image-job-12-attempt-1"]
  );
});

test("rejects invalid settlement amounts", async () => {
  const db = createDatabase();

  await assert.rejects(
    settleImageJobBudget({
      db,
      requestKey: "image-job-12-attempt-1",
      reservedAmountUsd: 0
    }),
    /reserved image cost/
  );

  assert.equal(
    db.calls.some(call => call.type === "run"),
    false
  );
});

test("releases an outstanding image budget reservation", async () => {
  const db = createDatabase();

  const result = await releaseImageJobBudget({
    db,
    requestKey: "image-job-12-attempt-1"
  });

  assert.equal(result.success, true);
  assert.equal(result.released, 1);

  const update = db.calls.find(
    call =>
      call.type === "run" &&
      call.sql.includes("status = 'released'")
  );

  assert.ok(update);
  assert.deepEqual(
    update.values,
    ["image-job-12-attempt-1"]
  );
});

test("does not report settlement when no reservation was updated", async () => {
  const db = createDatabase({
    updateChanges: 0
  });

  const result = await settleImageJobBudget({
    db,
    requestKey: "missing-reservation",
    reservedAmountUsd: 0.05
  });

  assert.equal(result.settled, false);
  assert.equal(result.updated, 0);
});

console.log("All image budget tests passed.");
console.log("No paid image provider was executed.");
