
import test from "node:test";
import assert from "node:assert/strict";

import {
  createImageJobProcessor
} from "../src/ai/image-job-processor.js";

function createJob() {
  return {
    id: 42,
    characterId: 7,
    providerId: "test_provider",
    status: "queued",
    prompt: "Test cinematic character portrait.",
    attemptCount: 0,
    resultStorageKey: null,
    resultContentType: null,
    errorCode: null,
    errorMessage: null
  };
}

function createFakeStorage() {
  const objects = new Map();

  return {
    objects,

    async put(key, value, options) {
      objects.set(key, {
        value: new Uint8Array(value),
        options
      });
    },

    async delete(key) {
      objects.delete(key);
    }
  };
}

function createDependencies(job, options = {}) {
  return {
    getImageJob: async () => job,

    inspectImageJobReadiness: () => ({
      ready: true,
      reasons: []
    }),

    resolveImageProvider: () => ({
      id: "test_provider"
    }),

    executeImageAdapter: async () => ({
      image: new Uint8Array([10, 20, 30, 40]),
      contentType: "image/png"
    }),

    markImageJobProcessing: async () => {
      job.status = "processing";
      job.attemptCount += 1;

      return {
        job: { ...job }
      };
    },

    markImageJobSucceeded: async ({
      resultStorageKey,
      resultContentType
    }) => {
      if (options.failSuccessTransition) {
        throw new Error("Simulated database success transition failure.");
      }

      job.status = "succeeded";
      job.resultStorageKey = resultStorageKey;
      job.resultContentType = resultContentType;

      return {
        job: { ...job }
      };
    },

    markImageJobFailed: async ({
      errorCode,
      errorMessage
    }) => {
      job.status = "failed";
      job.errorCode = errorCode;
      job.errorMessage = errorMessage;

      return {
        job: { ...job }
      };
    },

    reserveImageJobBudget: async () => ({
      allowed: true,
      reserved: true,
      requestKey: "test-storage-lifecycle-42",
      reservedAmountUsd: 0.05,
      budgetsReserved: 1
    }),

    settleImageJobBudget: async () => ({
      settled: true,
      updated: 1,
      actualCostUsd: 0.05
    })
  };
}

function createEnvironment(storage) {
  return {
    DB: {
      prepare() {
        throw new Error("Unexpected direct database access.");
      }
    },
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",
    IMAGE_STORAGE: storage,
    AI: {
      async run() {
        throw new Error("Real AI must not be called.");
      }
    }
  };
}

test("stores the generated image and persists its storage reference", async () => {
  const job = createJob();
  const storage = createFakeStorage();

  const processor = createImageJobProcessor(
    createDependencies(job)
  );

  const result = await processor({
    env: createEnvironment(storage),
    jobId: job.id
  });

  const expectedKey = "image-jobs/42/attempt-1.png";
  const savedObject = storage.objects.get(expectedKey);

  assert.equal(result.status, "succeeded");
  assert.equal(result.processed, true);
  assert.equal(job.status, "succeeded");
  assert.equal(job.resultStorageKey, expectedKey);
  assert.equal(job.resultContentType, "image/png");

  assert.ok(savedObject);
  assert.deepEqual(
    [...savedObject.value],
    [10, 20, 30, 40]
  );

  assert.equal(
    savedObject.options.httpMetadata.contentType,
    "image/png"
  );

  assert.equal(
    savedObject.options.customMetadata.imageJobId,
    "42"
  );

  assert.equal(result.storage.stored, true);
});

test("deletes the stored image if database success transition fails", async () => {
  const job = createJob();
  const storage = createFakeStorage();

  const processor = createImageJobProcessor(
    createDependencies(job, {
      failSuccessTransition: true
    })
  );

  const result = await processor({
    env: createEnvironment(storage),
    jobId: job.id
  });

  const expectedKey = "image-jobs/42/attempt-1.png";

  assert.equal(result.status, "failed");
  assert.equal(result.processed, false);
  assert.equal(job.status, "failed");

  assert.equal(
    storage.objects.has(expectedKey),
    false
  );

  assert.equal(result.storage.deleted, true);
});

console.log("Image job storage lifecycle tests passed.");
console.log("Only mock image data and fake storage were used.");
console.log("No real AI provider or paid storage was activated.");
