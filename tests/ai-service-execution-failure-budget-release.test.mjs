
import test from "node:test";
import assert from "node:assert/strict";

import { generateWithAI } from "../src/ai/ai-service.js";

import {
  registerAdapter,
  removeAdapter
} from "../src/ai/adapter-registry.js";

const mockAdapter = {
  async generate() {
    throw new Error(
      "The mock adapter should not execute in this test"
    );
  }
};

registerAdapter("mock", mockAdapter);

function createDatabase({
  failUsageLog = false,
  failBudgetRelease = false
} = {}) {
  const calls = [];

  const budgets = [
    {
      id: 1,
      scope_type: "global",
      scope_id: 0,
      enabled: 1
    },
    {
      id: 2,
      scope_type: "project",
      scope_id: 10,
      enabled: 1
    }
  ];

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
            results: budgets
          };
        },

        async run() {
          const call = {
            type: "run",
            sql,
            values: this.values
          };

          calls.push(call);

          if (
            failUsageLog &&
            sql.includes("INSERT INTO ai_usage")
          ) {
            throw new Error(
              "Simulated usage logging failure"
            );
          }

          if (
            failBudgetRelease &&
            sql.includes("UPDATE ai_budget_reservations") &&
            sql.includes("status = 'released'")
          ) {
            throw new Error(
              "Simulated budget release failure"
            );
          }

          let result = {
            meta: {
              changes: 0
            }
          };

          if (sql.includes("INSERT INTO ai_usage")) {
            result = {
              meta: {
                changes: 1,
                last_row_id: 202
              }
            };
          }

          if (
            sql.includes("UPDATE ai_budget_reservations") &&
            sql.includes("status = 'released'")
          ) {
            result = {
              meta: {
                changes: 2
              }
            };
          }

          call.result = result;

          return result;
        }
      };

      return statement;
    },

    async batch(statements) {
      calls.push({
        type: "batch",
        count: statements.length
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

function createRequest(db) {
  return generateWithAI(
    {
      provider: "mock",
      model: "mock-model-v1",
      task: "execution_failure_test",
      input: {
        prompt: "Test simulated execution failure"
      },
      options: {
        maxCostUsd: 0.05
      }
    },
    {
      env: {
        DB: db
      },
      projectId: 10,
      forceFailure: true
    }
  );
}

test(
  "logs AI execution failure and releases all budget reservations",
  async () => {
    const db = createDatabase();

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(
          error.message,
          /AI execution failed/
        );

        assert.match(
          error.message,
          /Usage log: saved/
        );

        assert.match(
          error.message,
          /Budget reservation: released/
        );

        return true;
      }
    );

    const reservationBatch = db.calls.find(
      call =>
        call.type === "batch" &&
        call.count === 2
    );

    assert.ok(
      reservationBatch,
      "Both applicable budgets must be reserved"
    );

    const failureLog = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(
      failureLog,
      "The failed execution must be logged"
    );

    assert.equal(
      failureLog.values[10],
      "failed"
    );

    const releaseCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.ok(
      releaseCall,
      "The reservations must be released"
    );

    assert.equal(
      releaseCall.result.meta.changes,
      2,
      "Both budget reservations must be released"
    );

    const completionCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.equal(
      completionCall,
      undefined,
      "A failed execution must never be marked completed"
    );
  }
);

test(
  "releases budget reservations even when failure logging fails",
  async () => {
    const db = createDatabase({
      failUsageLog: true
    });

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(
          error.message,
          /AI execution failed/
        );

        assert.match(
          error.message,
          /Usage log: not saved/
        );

        assert.match(
          error.message,
          /Budget reservation: released/
        );

        return true;
      }
    );

    const failureLogAttempt = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(
      failureLogAttempt,
      "The system must attempt to save the failure log"
    );

    const releaseCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.ok(
      releaseCall,
      "Budget release must still run after logging failure"
    );

    assert.equal(
      releaseCall.result.meta.changes,
      2,
      "Both reservations must be released"
    );
  }
);

test(
  "reports pending release when budget release itself fails",
  async () => {
    const db = createDatabase({
      failBudgetRelease: true
    });

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(
          error.message,
          /AI execution failed/
        );

        assert.match(
          error.message,
          /Simulated AI failure/
        );

        assert.match(
          error.message,
          /Usage log: saved/
        );

        assert.match(
          error.message,
          /Budget reservation: release pending/
        );

        return true;
      }
    );

    const failureLog = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(
      failureLog,
      "The original execution failure must be logged"
    );

    const releaseAttempt = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.ok(
      releaseAttempt,
      "The system must attempt to release reservations"
    );

    assert.equal(
      releaseAttempt.result,
      undefined,
      "A failed release must not be treated as successful"
    );
  }
);

test.after(() => {
  removeAdapter("mock");
});

console.log(
  "AI execution failure budget release tests completed."
);
