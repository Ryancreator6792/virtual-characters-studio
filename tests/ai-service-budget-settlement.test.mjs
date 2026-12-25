
import test from "node:test";
import assert from "node:assert/strict";

import { generateWithAI } from "../src/ai/ai-service.js";

import {
  registerAdapter,
  removeAdapter
} from "../src/ai/adapter-registry.js";

function createDatabase({
  budgets,
  settlementChanges,
  settlementError = null,
  usageInsertError = null
}) {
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

          if (sql.includes("INSERT INTO ai_usage")) {
            if (usageInsertError) {
              throw usageInsertError;
            }

            return {
              meta: {
                changes: 1,
                last_row_id: 101
              }
            };
          }

          if (
            sql.includes("UPDATE ai_budget_reservations") &&
            sql.includes("status = 'completed'")
          ) {
            if (settlementError) {
              throw settlementError;
            }

            return {
              meta: {
                changes: settlementChanges
              }
            };
          }

          return {
            meta: { changes: 1 }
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
        meta: { changes: 1 }
      }));
    }
  };

  return db;
}

let lastMockRequest = null;

const mockAdapter = {
  async generate(request) {
    lastMockRequest = request;
    return {
      provider: "mock",
      model: "mock-model-v1",
      output: {
        text: "Mock AI response"
      },
      usage: {
        prompt_tokens: 10,
        completion_tokens: 10,
        total_tokens: 20
      },
      status: "completed"
    };
  }
};

const cloudflareAdapter = {
  async generate() {
    return {
      provider: "cloudflare",
      model: "@cf/zai-org/glm-4.7-flash",
      output: {
        text: "Cloudflare response without usage metrics"
      },
      usage: {},
      status: "completed"
    };
  }
};

registerAdapter("mock", mockAdapter);
registerAdapter("cloudflare", cloudflareAdapter);

function twoBudgets() {
  return [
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
}

function threeBudgets() {
  return [
    ...twoBudgets(),
    {
      id: 3,
      scope_type: "character",
      scope_id: 20,
      enabled: 1
    }
  ];
}

async function runAIRequest(
  db,
  characterId = null,
  provider = "mock",
  model = null
) {
  return generateWithAI(
    {
      provider,
      model,
      task: "budget_settlement_test",
      input: {
        prompt: "Test budget settlement"
      },
      options: {
        maxCostUsd: 0.05
      }
    },
    {
      env: { DB: db },
      projectId: 10,
      ...(characterId ? { characterId } : {})
    }
  );
}

test(
  "successfully settles a request reserved against two budgets",
  async () => {
    const db = createDatabase({
      budgets: twoBudgets(),
      settlementChanges: 2
    });

    const result = await runAIRequest(db);

    assert.equal(result.output.text, "Mock AI response");
    assert.equal(result.budget_record.settled, true);
    assert.equal(result.budget_record.expectedSettlements, 2);
    assert.equal(result.budget_record.settlement.updated, 2);

    const batchCall = db.calls.find(
      call => call.type === "batch"
    );

    assert.equal(batchCall.count, 2);
  }
);

test(
  "successfully settles a request reserved against three budgets",
  async () => {
    const db = createDatabase({
      budgets: threeBudgets(),
      settlementChanges: 3
    });

    const result = await runAIRequest(db, 20);

    assert.equal(result.output.text, "Mock AI response");
    assert.equal(result.budget_record.settled, true);
    assert.equal(result.budget_record.expectedSettlements, 3);
    assert.equal(result.budget_record.settlement.updated, 3);

    const batchCall = db.calls.find(
      call => call.type === "batch"
    );

    assert.equal(batchCall.count, 3);
  }
);

test(
  "blocks success when only one of two budgets is settled",
  async () => {
    const db = createDatabase({
      budgets: twoBudgets(),
      settlementChanges: 1
    });

    await assert.rejects(
      () => runAIRequest(db),
      /budget reservation settlement count mismatch/
    );

    const settlementCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.ok(settlementCall);

    const batchCall = db.calls.find(
      call => call.type === "batch"
    );

    assert.equal(batchCall.count, 2);
  }
);

test(
  "blocks success when the database fails during settlement",
  async () => {
    const db = createDatabase({
      budgets: twoBudgets(),
      settlementChanges: 0,
      settlementError: new Error(
        "Simulated database settlement failure"
      )
    });

    await assert.rejects(
      () => runAIRequest(db),
      /budget settlement failed/
    );

    const settlementCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.ok(settlementCall);

    const releaseCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.equal(releaseCall, undefined);
  }
);

test(
  "blocks success when Cloudflare usage and actual cost are unavailable",
  async () => {
    const db = createDatabase({
      budgets: twoBudgets(),
      settlementChanges: 2
    });

    await assert.rejects(
      () => runAIRequest(
        db,
        null,
        "cloudflare",
        "@cf/zai-org/glm-4.7-flash"
      ),
      /actual cost is unavailable/
    );

    const usageInsert = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(usageInsert);

    const settlementCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.equal(settlementCall, undefined);

    const reservationCall = db.calls.find(
      call => call.type === "batch"
    );

    assert.equal(reservationCall.count, 2);
  }
);

test(
  "blocks success and keeps reservations active when usage logging fails",
  async () => {
    const db = createDatabase({
      budgets: twoBudgets(),
      settlementChanges: 2,
      usageInsertError: new Error(
        "Simulated AI usage database failure"
      )
    });

    await assert.rejects(
      () => runAIRequest(db),
      /usage record was not saved/
    );

    const usageInsert = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(usageInsert);

    const reservationCall = db.calls.find(
      call => call.type === "batch"
    );

    assert.ok(reservationCall);
    assert.equal(reservationCall.count, 2);

    const settlementCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.equal(settlementCall, undefined);

    const releaseCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'released'")
    );

    assert.equal(releaseCall, undefined);
  }
);

test.after(() => {
  removeAdapter("mock");
  removeAdapter("cloudflare");
});

console.log(
  "AI service budget settlement safety tests completed."
);


test("resolves the catalog default before adapter execution", async () => {
  const db = createDatabase({
    budgets: twoBudgets(),
    settlementChanges: 2
  });

  const result = await runAIRequest(db);

  assert.equal(lastMockRequest.model, "mock-model-v1");
  assert.equal(result.model, "mock-model-v1");
});

test("rejects an unregistered model before database or budget activity", async () => {
  const db = createDatabase({
    budgets: twoBudgets(),
    settlementChanges: 2
  });

  await assert.rejects(
    () => runAIRequest(db, null, "mock", "unregistered-model"),
    /No enabled model satisfies/
  );

  assert.equal(db.calls.length, 0);
});
