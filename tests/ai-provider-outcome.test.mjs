import test from "node:test";
import assert from "node:assert/strict";

import {
  executeAIRequest,
  isProviderNotAppliedError
} from "../src/ai/adapter-executor.js";
import {
  registerAdapter,
  removeAdapter
} from "../src/ai/adapter-registry.js";

const providerId = "test-outcome-capability";

test("only the per-invocation adapter capability can mint a trusted not-applied error", async () => {
  const adapter = {
    async generate(_request, _context, outcome) {
      assert.equal(typeof outcome?.createNotAppliedError, "function");
      throw outcome.createNotAppliedError("Provider contract rejected before acceptance");
    }
  };
  registerAdapter(providerId, adapter);
  try {
    await assert.rejects(
      () => executeAIRequest({
        provider: providerId,
        task: "known-rejection",
        input: { prompt: "test" }
      }),
      error => {
        assert.equal(isProviderNotAppliedError(error), true);
        assert.equal(error.name, "ProviderNotAppliedError");
        return true;
      }
    );
  } finally {
    removeAdapter(providerId);
  }
});

test("caller context cannot inject or replace the adapter outcome capability", async () => {
  let receivedCapability;
  const adapter = {
    async generate(_request, context, outcome) {
      receivedCapability = outcome.createNotAppliedError;
      assert.notEqual(receivedCapability, context.createNotAppliedError);
      throw new Error("ambiguous provider failure");
    }
  };
  registerAdapter(providerId, adapter);
  try {
    await assert.rejects(
      () => executeAIRequest({
        provider: providerId,
        task: "caller-injection",
        input: { prompt: "test" }
      }, {
        createNotAppliedError: () => new Error("caller-forged")
      }),
      error => {
        assert.equal(isProviderNotAppliedError(error), false);
        return true;
      }
    );
    assert.equal(typeof receivedCapability, "function");
  } finally {
    removeAdapter(providerId);
  }
});

test("spoofed properties and forged prototypes remain ambiguous", () => {
  const spoofed = new Error("ambiguous");
  spoofed.providerOutcome = "not_applied";
  assert.equal(isProviderNotAppliedError(spoofed), false);

  const forged = Object.create(Error.prototype);
  forged.name = "ProviderNotAppliedError";
  forged.message = "forged";
  assert.equal(isProviderNotAppliedError(forged), false);
});

test("primitive values cannot be classified as trusted provider outcomes", () => {
  assert.equal(isProviderNotAppliedError(null), false);
  assert.equal(isProviderNotAppliedError("not_applied"), false);
  assert.equal(isProviderNotAppliedError({ providerOutcome: "not_applied" }), false);
});
