import test from "node:test";
import assert from "node:assert/strict";

import {
  deriveSideEffectOutcomeFromEffects,
  getAgentTaskSideEffectOutcome
} from "../src/agents/agent-task-side-effect-outcome.js";

test("no journal entries means no side effect", () => {
  assert.equal(deriveSideEffectOutcomeFromEffects([]), "none");
});

test("prepared effects are known not to have been dispatched", () => {
  assert.equal(deriveSideEffectOutcomeFromEffects([{ state: "prepared" }]), "not_started");
  assert.equal(deriveSideEffectOutcomeFromEffects([
    { state: "prepared" }, { state: "prepared" }
  ]), "not_started");
});

test("confirmed not-applied effects remain safe for policy-checked retry", () => {
  assert.equal(deriveSideEffectOutcomeFromEffects([{ state: "not_applied" }]), "not_applied");
  assert.equal(deriveSideEffectOutcomeFromEffects([
    { state: "prepared" }, { state: "reconciled_not_applied" }
  ]), "not_applied");
});

test("applied effects prevent automatic retry", () => {
  assert.equal(deriveSideEffectOutcomeFromEffects([{ state: "applied" }]), "applied");
  assert.equal(deriveSideEffectOutcomeFromEffects([
    { state: "reconciled_applied" }, { state: "prepared" }
  ]), "applied");
});

test("dispatching or unknown effects force reconciliation even beside safe records", () => {
  assert.equal(deriveSideEffectOutcomeFromEffects([{ state: "dispatching" }]), "unknown");
  assert.equal(deriveSideEffectOutcomeFromEffects([
    { state: "not_applied" }, { state: "unknown" }
  ]), "unknown");
});

test("invalid or malformed journal states fail closed", () => {
  assert.throws(() => deriveSideEffectOutcomeFromEffects(null), /array/);
  assert.throws(() => deriveSideEffectOutcomeFromEffects([{}]), /valid state/);
  assert.throws(() => deriveSideEffectOutcomeFromEffects([{ state: "queued" }]), /unsupported state/);
});

test("database-backed outcome reports count and unresolved effects", async () => {
  const db = {
    prepare(sql) {
      assert.match(sql, /FROM agent_task_effects/);
      return {
        bind(taskId) {
          assert.equal(taskId, 17);
          return this;
        },
        async all() {
          return { results: [
            { id: 1, task_id: 17, state: "prepared" },
            { id: 2, task_id: 17, state: "unknown" }
          ] };
        }
      };
    }
  };
  const result = await getAgentTaskSideEffectOutcome({ db, taskId: 17 });
  assert.deepEqual(result, {
    outcome: "unknown",
    effectCount: 2,
    unresolvedEffectCount: 1
  });
});
