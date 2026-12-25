import test from "node:test";
import assert from "node:assert/strict";

import {
  MODEL_CATALOG,
  getModel,
  listModels,
  selectModel
} from "../src/ai/model-catalog.js";
import { getProvider } from "../src/ai/provider-registry.js";

test("model catalog records are immutable and preserve exact model identifier case", () => {
  assert.equal(Object.isFrozen(MODEL_CATALOG), true);
  assert.equal(Object.isFrozen(MODEL_CATALOG[0]), true);
  assert.equal(Object.isFrozen(MODEL_CATALOG[0].capabilities), true);
  assert.equal(getModel("  mock-model-v1 ").id, "mock-model-v1");
  assert.equal(getModel("MOCK-MODEL-V1"), null);
  assert.equal(getModel("__proto__"), null);
  assert.equal(getModel("constructor"), null);
});

test("model listing filters by canonical provider and enabled state", () => {
  assert.deepEqual(
    listModels({ provider: " CLOUDFLARE ", enabledOnly: true }).map((model) => model.id),
    ["@cf/zai-org/glm-4.7-flash"]
  );
  assert.deepEqual(
    listModels({ provider: "mock" }).map((model) => model.id),
    ["mock-model-v1"]
  );
});

test("selects the explicitly registered default model for an enabled provider", () => {
  const selected = selectModel({
    provider: " CLOUDFLARE ",
    requiredCapabilities: ["TEXT-GENERATION"]
  }, getProvider);

  assert.equal(selected.id, "@cf/zai-org/glm-4.7-flash");
  assert.equal(selected.provider, "cloudflare");
  assert.deepEqual(selected.capabilities, ["text-generation"]);
  assert.equal(Object.isFrozen(selected), true);
});

test("requires exact model identity when a model is supplied", () => {
  assert.equal(
    selectModel({ provider: "mock", model: "mock-model-v1" }, getProvider).id,
    "mock-model-v1"
  );
  assert.throws(
    () => selectModel({ provider: "mock", model: "MOCK-MODEL-V1" }, getProvider),
    /No enabled model satisfies/
  );
  assert.throws(
    () => selectModel({ provider: "mock", model: "not-registered" }, getProvider),
    /No enabled model satisfies/
  );
});

test("fails closed for disabled providers and unsupported capabilities", () => {
  assert.throws(
    () => selectModel({ provider: "openai" }, getProvider),
    /disabled or unknown/
  );
  assert.throws(
    () => selectModel({
      provider: "cloudflare",
      requiredCapabilities: ["image-generation"]
    }, getProvider),
    /No enabled model satisfies/
  );
});

test("rejects malformed provider, model, capability, and lookup inputs", () => {
  assert.throws(() => selectModel({}, getProvider), /provider ID/);
  assert.throws(() => selectModel({ provider: "cloudflare", model: " " }, getProvider), /model ID/);
  assert.throws(() => selectModel({
    provider: "cloudflare",
    requiredCapabilities: [" "]
  }, getProvider), /capabilities/);
  assert.throws(() => selectModel({ provider: "cloudflare" }), /eligibility lookup/);
});
