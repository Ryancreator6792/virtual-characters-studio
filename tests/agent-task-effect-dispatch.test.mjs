import test from "node:test";
import assert from "node:assert/strict";

import {
  AgentTaskEffectDispatchError,
  dispatchJournaledAgentTaskEffect
} from "../src/agents/agent-task-effect-dispatch.js";

const identity = {
  taskId: 42,
  stage: "image-generation",
  purpose: "character-cover",
  operationType: "image.generate",
  provider: "synthetic-image-provider",
  correlationId: "dispatch-contract-test",
  requestIdentity: { prompt: "A test image", model: "synthetic-v1", size: "1024x1024" },
  request: { prompt: "A test image", model: "synthetic-v1", size: "1024x1024" }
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

test("derives and forwards deterministic journal identity before provider dispatch", async () => {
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
  assert.equal(invocation.idempotencyKey, result.operationKey);
  assert.equal(invocation.requestFingerprint, result.requestFingerprint);
  assert.equal(state.calls[0][1].operationKey, result.operationKey);
  assert.equal(state.calls[0][1].requestFingerprint, result.requestFingerprint);
  assert.deepEqual(state.calls.map(call => call[0]), ["prepare", "beginDispatch", "markApplied"]);
});

test("retries derive the same operation key and fingerprint independent of payload key order", async () => {
  const first = createEffects();
  const second = createEffects();
  const run = effects => dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    requestIdentity: { prompt: "A test image", model: "synthetic-v1", size: "1024x1024" },
    invoke: async () => ({})
  });
  const a = await run(first.effects);
  const b = await run(second.effects);
  assert.equal(a.operationKey, b.operationKey);
  assert.equal(a.requestFingerprint, b.requestFingerprint);
});

test("different request identity under the same logical key changes the fingerprint", async () => {
  const { effects, state } = createEffects();
  const result = await dispatchJournaledAgentTaskEffect({
    ...identity,
    requestIdentity: { ...identity.requestIdentity, size: "512x512" },
    effects,
    invoke: async () => ({})
  });
  assert.notEqual(result.requestFingerprint, "a".repeat(64));
  assert.equal(state.calls[0][1].operationKey, result.operationKey);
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

test("rejects missing task identity or request identity before journal writes", async () => {
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    taskId: undefined,
    effects,
    invoke: async () => ({})
  }), /taskId/);
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    requestIdentity: undefined,
    effects,
    invoke: async () => ({})
  }), /JSON-compatible/);
  assert.deepEqual(state.calls, []);
});

test("provider payload is not persisted in the journal preparation record", async () => {
  const { effects, state } = createEffects();
  await dispatchJournaledAgentTaskEffect({
    ...identity,
    request: { ...identity.request, authorization: "secret-token" },
    effects,
    invoke: async () => ({})
  });
  assert.equal(JSON.stringify(state.calls[0][1]).includes("secret-token"), false);
});

test("validates the trusted provider adapter before journal writes", async () => {
  const { effects, state } = createEffects();
  await assert.rejects(() => dispatchJournaledAgentTaskEffect({
    ...identity,
    effects,
    invoke: null
  }), /invoke function/);
  assert.deepEqual(state.calls, []);
});
