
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

function createDatabase() {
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
          calls.push({
            type: "run",
            sql,
            values: this.values
          });

          if (sql.includes("INSERT INTO ai_usage")) {
            return {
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
            return {
              meta: {
                changes: 2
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
  "logs AI execution failure and releases all budget reservations",
  async () => {
    const db = createDatabase();

    await assert.rejects(
      () => generateWithAI(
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
      ),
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
      "Both applicable budgets must be reserved before execution"
    );

    const failureLog = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(
      failureLog,
      "The failed AI execution must be logged"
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
      "The outstanding reservations must be released"
    );

    assert.equal(
      releaseCall.meta,
      undefined
    );

    const completionCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.equal(
      completionCall,
      undefined,
      "A failed AI execution must never be marked completed"
    );

    assert.equal(
      db.calls.filter(
        call =>
          call.type === "run" &&
          call.sql.includes("INSERT INTO ai_usage")
      ).length,
      1
    );
  }
);

test.after(() => {
  removeAdapter("mock");
});

console.log(
  "AI execution failure budget release tests completed."
);
