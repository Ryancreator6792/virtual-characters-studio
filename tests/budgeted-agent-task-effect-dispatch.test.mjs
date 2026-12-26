import test from "node:test";
import assert from "node:assert/strict";

import {
  dispatchBudgetedJournaledAgentTaskEffect
} from "../src/ai/budgeted-agent-task-effect-dispatch.js";
import {
  reserveAIBudgetForEffect
} from "../src/ai/budget-manager.js";

const identity = {
  taskId: 42,
  stage: "text-generation",
  purpose: "character-introduction",
  operationType: "text.generate",
  requestIdentity: {
    provider: "synthetic-provider",
    model: "synthetic-model-v1",
    prompt: "Create a short introduction"
  },
  provider: "synthetic-provider",
  request: { prompt: "Create a short introduction" },
  estimatedCostUsd: 0.05,
  projectId: 7,
  characterId: 9
};

function createDatabase(existingRows = []) {
  const rows = existingRows.map(row => ({ ...row }));
  const budgets = [
    { id: 1, scope_type: "global", scope_id: 0, daily_limit_usd: 1, monthly_limit_usd: 10 },
    { id: 2, scope_type: "project", scope_id: 7, daily_limit_usd: 1, monthly_limit_usd: 10 },
    { id: 3, scope_type: "character", scope_id: 9, daily_limit_usd: 1, monthly_limit_usd: 10 }
  ];
  const db = {
    rows,
    budgets,
    prepare(sql) {
      const statement = {
        sql,
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async all() {
          if (sql.includes("FROM ai_budgets")) return { results: budgets };
          if (sql.includes("FROM ai_budget_reservations")) {
            const key = this.values[0];
            return { results: rows.filter(row => row.request_key === key) };
          }
          return { results: [] };
        },
        async first() {
          if (sql.includes("FROM ai_budget_reservations")) {
            const key = this.values[0];
            return rows.find(row => row.request_key === key) ?? null;
          }
          return null;
        },
        async run() {
          if (sql.includes("UPDATE ai_budget_reservations")) {
            const isCompleted = sql.includes("status = 'completed'");
            const requestKey = isCompleted ? this.values[1] : this.values[0];
            let changes = 0;
            for (const row of rows) {
              if (row.request_key !== requestKey || row.status !== "reserved") continue;
              row.status = isCompleted ? "completed" : "released";
              if (isCompleted) row.actual_cost_usd = this.values[0];
              changes += 1;
            }
            return { meta: { changes } };
          }
          return { meta: { changes: 1 } };
        }
      };
      return statement;
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) {
        const [budgetId, requestKey, taskId, projectId, characterId, amount] = statement.values;
        if (!rows.some(row => row.request_key === requestKey && row.budget_id === budgetId)) {
          rows.push({
            budget_id: budgetId,
            request_key: requestKey,
            task_id: taskId,
            project_id: projectId,
            character_id: characterId,
            reserved_amount_usd: amount,
            actual_cost_usd: null,
            status: "reserved",
            current_day: 1,
            current_month: 1
          });
          results.push({ meta: { changes: 1 } });
        } else {
          results.push({ meta: { changes: 0 } });
        }
      }
      return results;
    }
  };
  return db;
}

function createEffects(initialState = "prepared", allowBegin = true) {
  const state = { value: initialState, calls: [] };
  const effect = { id: 11, state: initialState };
  return {
    state,
    effects: {
      async prepare(input) {
        state.calls.push("prepare");
        return { created: true, effect: { ...effect, state: state.value }, input };
      },
      async beginDispatch() {
        state.calls.push("beginDispatch");
        if (!allowBegin || state.value !== "prepared") return { transitioned: false };
        state.value = "dispatching";
        return { transitioned: true };
      },
      async markApplied() {
        state.calls.push("markApplied");
        if (state.value !== "dispatching") return { transitioned: false };
        state.value = "applied";
        return { transitioned: true };
      },
      async markNotApplied() {
        state.calls.push("markNotApplied");
        if (state.value !== "dispatching") return { transitioned: false };
        state.value = "not_applied";
        return { transitioned: true };
      },
      async markUnknown() {
        state.calls.push("markUnknown");
        if (state.value !== "dispatching") return { transitioned: false };
        state.value = "unknown";
        return { transitioned: true };
      }
    }
  };
}

test("reserves budget before dispatch, records usage, settles, then confirms effect", async () => {
  const db = createDatabase();
  const { effects, state } = createEffects();
  const order = [];
  const result = await dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => {
      order.push("provider");
      return { operation_id: "synthetic-op-42", output: "ok" };
    },
    getProviderOperationId: response => response.operation_id,
    recordUsage: async () => {
      order.push("usage");
      return { saved: true, estimated_cost_usd: 0.012 };
    }
  });

  assert.equal(result.outcome, "applied");
  assert.equal(result.budget_record.settled, true);
  assert.equal(result.budget_record.budgetsReserved, 3);
  assert.deepEqual(order, ["provider", "usage"]);
  assert.deepEqual(state.calls, ["prepare", "beginDispatch", "markApplied"]);
  assert.equal(db.rows.length, 3);
  assert.ok(db.rows.every(row => row.status === "completed"));
  assert.ok(db.rows.every(row => row.actual_cost_usd === 0.012));
});

test("authoritative not-applied outcome releases all matching reservations", async () => {
  const db = createDatabase();
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => { throw new Error("rejected before acceptance"); },
    isDefinitelyNotApplied: () => true,
    recordUsage: async () => ({ saved: true, estimated_cost_usd: 0.01 })
  }), error => error.outcome === "not_applied");

  assert.equal(state.value, "not_applied");
  assert.equal(db.rows.length, 3);
  assert.ok(db.rows.every(row => row.status === "released"));
});

test("ambiguous provider failure retains budget reservations and quarantines effect", async () => {
  const db = createDatabase();
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => { throw new Error("connection lost after request write"); },
    recordUsage: async () => ({ saved: true, estimated_cost_usd: 0.01 })
  }), error => error.outcome === "unknown");

  assert.equal(state.value, "unknown");
  assert.equal(db.rows.length, 3);
  assert.ok(db.rows.every(row => row.status === "reserved"));
});

test("does not call provider when the durable begin-dispatch transition is denied", async () => {
  const db = createDatabase();
  const { effects } = createEffects("prepared", false);
  let invoked = false;
  await assert.rejects(() => dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => { invoked = true; },
    recordUsage: async () => ({ saved: true, estimated_cost_usd: 0.01 })
  }), error => error.outcome === "not_dispatched");

  assert.equal(invoked, false);
  assert.equal(db.rows.length, 3);
  assert.ok(db.rows.every(row => row.status === "released"));
});

test("reuses only an exact matching active reservation for the same effect", async () => {
  const requestKey = "effect:v1:42:stable-test-key";
  const existingRows = [1, 2, 3].map(budget_id => ({
    budget_id,
    request_key: requestKey,
    task_id: 42,
    project_id: 7,
    character_id: 9,
    reserved_amount_usd: 0.05,
    status: "reserved",
    current_day: 1,
    current_month: 1
  }));
  const db = createDatabase(existingRows);
  const result = await reserveAIBudgetForEffect({
    db,
    requestKey,
    estimatedCostUsd: 0.05,
    taskId: 42,
    projectId: 7,
    characterId: 9
  });
  assert.equal(result.allowed, true);
  assert.equal(result.idempotent, true);
  assert.equal(result.budgetsReserved, 3);
  assert.equal(db.rows.length, 3);
});

test("fails closed when an existing reservation differs from the logical request", async () => {
  const requestKey = "effect:v1:42:conflict-test-key";
  const db = createDatabase([{
    budget_id: 1,
    request_key: requestKey,
    task_id: 42,
    project_id: 7,
    character_id: 9,
    reserved_amount_usd: 0.04,
    status: "reserved",
    current_day: 1,
    current_month: 1
  }]);
  const result = await reserveAIBudgetForEffect({
    db,
    requestKey,
    estimatedCostUsd: 0.05,
    taskId: 42,
    projectId: 7,
    characterId: 9
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "existing_reservation_conflict");
  assert.equal(db.rows.length, 1);
});


test("usage or settlement failure marks the provider effect unknown and retains budget", async () => {
  const db = createDatabase();
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => ({ output: "provider accepted" }),
    recordUsage: async () => ({ saved: false })
  }), error => error.outcome === "response_finalization_pending");

  assert.equal(state.value, "unknown");
  assert.equal(db.rows.length, 3);
  assert.ok(db.rows.every(row => row.status === "reserved"));
});


test("rejects a missing actual cost instead of silently settling zero", async () => {
  const db = createDatabase();
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => ({ output: "provider accepted" }),
    recordUsage: async () => ({ saved: true, estimated_cost_usd: null })
  }), error => error.outcome === "response_finalization_pending");

  assert.equal(state.value, "unknown");
  assert.ok(db.rows.every(row => row.status === "reserved"));
});


test("does not reuse an active reservation from a previous daily budget window", async () => {
  const requestKey = "effect:v1:42:expired-day-window";
  const db = createDatabase([1, 2, 3].map(budget_id => ({
    budget_id,
    request_key: requestKey,
    task_id: 42,
    project_id: 7,
    character_id: 9,
    reserved_amount_usd: 0.05,
    status: "reserved",
    current_day: 0,
    current_month: 1
  })));
  const result = await reserveAIBudgetForEffect({
    db,
    requestKey,
    estimatedCostUsd: 0.05,
    taskId: 42,
    projectId: 7,
    characterId: 9
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "existing_reservation_conflict");
});


test("settles actual overrun but explicitly blocks downstream success", async () => {
  const db = createDatabase();
  const { effects, state } = createEffects();
  const result = await dispatchBudgetedJournaledAgentTaskEffect({
    ...identity,
    db,
    effects,
    invoke: async () => ({ output: "provider accepted" }),
    recordUsage: async () => ({ saved: true, estimated_cost_usd: 0.08 })
  });

  assert.equal(result.outcome, "applied");
  assert.equal(result.budget_record.settled, true);
  assert.equal(result.budget_record.exceededReservation, true);
  assert.equal(result.budget_record.successAllowed, false);
  assert.equal(state.value, "applied");
  assert.ok(db.rows.every(row => row.status === "completed"));
});
