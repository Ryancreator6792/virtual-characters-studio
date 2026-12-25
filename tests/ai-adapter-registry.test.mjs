import test from "node:test";
import assert from "node:assert/strict";

import {
  getAdapter,
  hasAdapter,
  listRegisteredAdapters,
  registerAdapter,
  removeAdapter
} from "../src/ai/adapter-registry.js";

test("registered adapter exposes an immutable callable snapshot", async () => {
  const originalGenerate = async function (input) {
    return { provider: this.providerName, input };
  };
  const sourceAdapter = {
    providerName: "snapshot-provider",
    generate: originalGenerate
  };

  assert.equal(registerAdapter(" Snapshot-Test ", sourceAdapter), true);

  sourceAdapter.generate = async () => ({ provider: "replaced" });
  sourceAdapter.providerName = "mutated-provider";

  const registered = getAdapter("SNAPSHOT-TEST");
  assert.equal(Object.isFrozen(registered), true);
  assert.equal(registered.generate, registered.generate);
  assert.deepEqual(
    await registered.generate("payload"),
    { provider: "mutated-provider", input: "payload" }
  );
  assert.throws(() => {
    registered.generate = async () => ({ provider: "tampered" });
  }, TypeError);

  assert.equal(removeAdapter("snapshot-test"), true);
});

test("adapter registration rejects invalid contracts and duplicate canonical IDs", () => {
  assert.throws(() => registerAdapter(" ", { generate() {} }), /valid provider ID/);
  assert.throws(() => registerAdapter("invalid-adapter", null), /generate function/);
  assert.throws(() => registerAdapter("invalid-adapter", {}), /generate function/);

  registerAdapter(" Duplicate-Test ", { generate() {} });
  assert.throws(
    () => registerAdapter("duplicate-test", { generate() {} }),
    /already registered/
  );
  assert.equal(removeAdapter("DUPLICATE-TEST"), true);
});

test("adapter registry reports canonical IDs and supports explicit removal", () => {
  registerAdapter("zeta-test", { generate() {} });
  registerAdapter("alpha-test", { generate() {} });

  assert.equal(hasAdapter(" ALPHA-TEST "), true);
  assert.deepEqual(
    listRegisteredAdapters().filter(id => id.endsWith("-test")),
    ["alpha-test", "zeta-test"]
  );

  assert.equal(removeAdapter("alpha-test"), true);
  assert.equal(removeAdapter("alpha-test"), false);
  assert.equal(getAdapter("alpha-test"), null);
  assert.equal(removeAdapter("zeta-test"), true);
});
