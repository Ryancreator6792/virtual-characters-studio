
import assert from "node:assert/strict";

import {
  registerImageAdapter,
  getImageAdapter,
  hasImageAdapter,
  listImageAdapters,
  executeImageAdapter
} from "../src/ai/image-adapter-executor.js";

let mockCalls = 0;

const mockImageAdapter = {
  id: "local_test",

  async generate() {
    mockCalls++;

    return {
      provider: "test_provider",
      adapter: "local_test",
      model: "mock-image-v1",
      image: new Uint8Array([1, 2, 3, 4]),
      usage: null
    };
  }
};

// Test 1: Registration
assert.equal(
  registerImageAdapter(mockImageAdapter),
  true
);

assert.equal(
  hasImageAdapter("local_test"),
  true
);

assert.equal(
  getImageAdapter("local_test"),
  mockImageAdapter
);

// Test 2: Duplicate registration protection
assert.throws(() => {
  registerImageAdapter(mockImageAdapter);
});

// Test 3: Adapter listing
assert.ok(
  listImageAdapters().includes("local_test")
);

// Test 4: Safe mock execution
const result = await executeImageAdapter({
  env: {
    IMAGE_GENERATION_ENABLED: "true"
  },
  provider: {
    id: "test_provider",
    adapter: "local_test"
  },
  prompt: "A fictional cinematic character portrait."
});

assert.ok(result.image instanceof Uint8Array);
assert.equal(result.image.length, 4);
assert.equal(mockCalls, 1);

// Test 5: Cost protection
await assert.rejects(
  executeImageAdapter({
    env: {
      IMAGE_GENERATION_ENABLED: "false"
    },
    provider: {
      id: "test_provider",
      adapter: "local_test"
    },
    prompt: "A fictional cinematic character portrait."
  }),
  /Image generation is disabled/
);

assert.equal(
  mockCalls,
  1,
  "Disabled execution must not call the adapter."
);

console.log("All image adapter tests passed.");
console.log("No real AI model was called.");
