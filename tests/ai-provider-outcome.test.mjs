import test from "node:test";
import assert from "node:assert/strict";

import {
  ProviderNotAppliedError,
  isProviderNotAppliedError
} from "../src/ai/provider-outcome.js";

test("accepts only a constructed trusted not-applied error", () => {
  const error = new ProviderNotAppliedError("Provider rejected before acceptance");
  assert.equal(isProviderNotAppliedError(error), true);
  assert.equal(error.name, "ProviderNotAppliedError");
});

test("does not trust a generic error with a spoofed outcome property", () => {
  const error = new Error("Ambiguous provider failure");
  error.providerOutcome = "not_applied";
  assert.equal(isProviderNotAppliedError(error), false);
});

test("does not trust a forged prototype without the private instance brand", () => {
  const forged = Object.create(ProviderNotAppliedError.prototype);
  forged.message = "Forged error";
  assert.equal(forged instanceof ProviderNotAppliedError, true);
  assert.equal(isProviderNotAppliedError(forged), false);
});

test("does not classify primitive values or null as not-applied evidence", () => {
  assert.equal(isProviderNotAppliedError(null), false);
  assert.equal(isProviderNotAppliedError("not_applied"), false);
  assert.equal(isProviderNotAppliedError({ providerOutcome: "not_applied" }), false);
});
