
import test from "node:test";
import assert from "node:assert/strict";

import {
  PROVIDERS,
  getProvider,
  listProviders
} from "../src/ai/provider-registry.js";

import {
  selectProvider,
  getAvailableProviders
} from "../src/ai/model-router.js";

test("normalizes provider IDs before selection", () => {
  const provider = selectProvider("  CLOUDFLARE  ");

  assert.equal(provider.id, "cloudflare");
  assert.equal(provider.name, "Cloudflare AI");
  assert.equal(provider.adapter, "cloudflare");
  assert.equal(provider.secretBinding, null);
});

test("rejects unknown and prototype-inherited provider names", () => {
  for (const providerId of [
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
    "unknown-provider"
  ]) {
    assert.equal(getProvider(providerId), null);
    assert.throws(
      () => selectProvider(providerId),
      /Unknown AI provider/
    );
  }
});

test("rejects non-string and blank provider IDs", () => {
  for (const providerId of [null, undefined, 1, {}, "   "]) {
    assert.equal(getProvider(providerId), null);
    assert.throws(
      () => selectProvider(providerId),
      /Unknown AI provider/
    );
  }
});

test("normalizes disabled provider IDs before applying enablement", () => {
  assert.throws(
    () => selectProvider("  OPENAI "),
    /AI provider is currently disabled: openai/
  );
});

test("provider definitions and individual records are immutable", () => {
  assert.equal(Object.isFrozen(PROVIDERS), true);
  assert.equal(Object.isFrozen(PROVIDERS.cloudflare), true);
  assert.throws(() => {
    PROVIDERS.cloudflare.enabled = false;
  }, TypeError);
  assert.equal(getProvider("cloudflare").enabled, true);
});

test("available provider listing contains only enabled providers", () => {
  const available = getAvailableProviders().map(
    provider => provider.id
  );

  assert.deepEqual(available, ["cloudflare", "mock"]);
  assert.deepEqual(
    listProviders().filter(provider => provider.enabled).map(
      provider => provider.id
    ),
    available
  );
});

test("selected provider metadata is immutable", () => {
  const selected = selectProvider("mock");

  assert.equal(Object.isFrozen(selected), true);
  assert.throws(() => {
    selected.id = "openai";
  }, TypeError);
  assert.equal(selected.id, "mock");
});
