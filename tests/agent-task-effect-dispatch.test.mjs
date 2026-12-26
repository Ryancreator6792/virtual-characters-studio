import test from "node:test";
import assert from "node:assert/strict";

import {
  AgentTaskEffectDispatchError,
  dispatchJournaledAgentTaskEffect
} from "../src/agents/agent-task-effect-dispatch.js";

const identity = {
  operationKey: "character:42:image:cover:v1",
  operationType: "image.generate",
  requestFingerprint: "a".repeat(64),
  provider: "synthetic-image-provider",
  correlationId: "dispatch-contract-test",
  request: { prompt: "A test image" }
};

function createEffects(initialState = "prepared", beginAllowed = true) {
  const state = { value: initialState, calls: [] };
  const effect = { id: 9, state: initialState };
  const effects = {
    async prepare(input) {
      state.calls.push(["prepare", input]);
      return { created: initialState === "prepared", effect: { ...effect, state: state.value } };
    },
    async beginDispatch(input) {
      state.calls.push(["beginDispatch", input]);
      if (!beginAllowed || state.value !== "prepared") return { transitioned: false };
      state.value = "dispatching";
      return { transitioned: true };
    },
    async markApplied(input) {
      state.calls.push(["markApplied", input]);
      if (state.value !== "dispatching") return { transitioned: false };
      state.value = "applied";
      return { transitioned: true };
    },
    async markNotApplied(input) {
      state.calls.push(["markNotApplied", input]);
      if (state.value !== "dispatching") return { transitioned: false };
      state.value = "not_applied";
      return { transitioned: true };
    },
    async markUnknown(input) {
      state.calls.push(["markUnknown", input]);
      if (state.value !== "dispatching") return { transitioned: false };
      state.value = "unknown";
      return { transitioned: true };
    }
  };
  return { effects, state };
}

test("dispatches only after durable intent and forwards the stable idempotency identity", async () => {
  const { effects, state } = createEffects();
  let invocation;
  const result = await dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: async input => {
      invocation = input;
      return { operation_id: "provider-op-42", image_url: "synthetic://image" };
    },
    getProviderOperationId: response => response.operation_id
  });

  assert.equal(result.dispatched, true);
  assert.equal(result.outcome, "applied");
  assert.equal(result.providerOperationId, "provider-op-42");
  assert.equal(state.value, "applied");
  assert.equal(invocation.idempotencyKey, identity.operationKey);
  assert.equal(invocation.requestFingerprint, identity.requestFingerprint);
  assert.deepEqual(state.calls.map(call => call[0]), ["prepare", "beginDispatch", "markApplied"]);
});

test("does not call a provider when beginDispatch is not durably confirmed", async () => {
  const { effects, state } = createEffects("prepared", false);
  let invoked = false;

  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: async () => { invoked = true; }
  }), error => error instanceof AgentTaskEffectDispatchError &&
    error.outcome === "not_dispatched");

  assert.equal(invoked, false);
  assert.deepEqual(state.calls.map(call => call[0]), ["prepare", "beginDispatch"]);
});

test("an already-applied logical operation is not dispatched again", async () => {
  const { effects, state } = createEffects("applied");
  let invoked = false;
  const result = await dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: async () => { invoked = true; }
  });

  assert.equal(result.dispatched, false);
  assert.equal(result.outcome, "already_applied");
  assert.equal(invoked, false);
  assert.deepEqual(state.calls.map(call => call[0]), ["prepare"]);
});

test("ambiguous provider failure is journaled as unknown and never auto-retried", async () => {
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: async () => { throw new Error("connection closed after request write"); }
  }), error => error instanceof AgentTaskEffectDispatchError &&
    error.outcome === "unknown");

  assert.equal(state.value, "unknown");
  assert.deepEqual(state.calls.map(call => call[0]), ["prepare", "beginDispatch", "markUnknown"]);
});

test("only an explicit authoritative classifier may record not_applied", async () => {
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: async () => { throw new Error("provider rejected before acceptance"); },
    isDefinitelyNotApplied: () => true
  }), error => error instanceof AgentTaskEffectDispatchError &&
    error.outcome === "not_applied");

  assert.equal(state.value, "not_applied");
  assert.deepEqual(state.calls.map(call => call[0]), ["prepare", "beginDispatch", "markNotApplied"]);
});

test("unknown and dispatching records block another provider invocation", async () => {
  for (const existingState of ["dispatching", "unknown", "not_applied", "reconciled_not_applied"]) {
    const { effects, state } = createEffects(existingState);
    let invoked = false;
    await assert.rejects(() => dispatchJournaledAgentTaskEffect({
      ...identity,
      effects,
      invoke: async () => { invoked = true; }
    }), error => error instanceof AgentTaskEffectDispatchError &&
      error.outcome === "requires_reconciliation");
    assert.equal(invoked, false, existingState);
    assert.deepEqual(state.calls.map(call => call[0]), ["prepare"]);
  }
});

test("validates the fingerprint and required provider adapter before journal writes", async () => {
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    requestFingerprint: "not-a-fingerprint",
    effects,
    invoke: async () => ({})
  }), /SHA-256/);
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: null
  }), /invoke function/);
  assert.deepEqual(state.calls, []);
});
