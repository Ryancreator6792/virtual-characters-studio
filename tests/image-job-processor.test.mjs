
import test from "node:test";
import assert from "node:assert/strict";

import {
  createImageJobProcessor,
  processImageJob
} from "../src/ai/image-job-processor.js";

function createJob(overrides = {}) {
  return {
    id: 12,
    characterId: 1,
    providerId: "cloudflare_flux",
    modelId: null,
    status: "queued",
    prompt: "A detailed cinematic portrait of an original fantasy character.",
    attemptCount: 0,
    resultStorageKey: null,
    resultContentType: null,
    errorCode: null,
    ...overrides
  };
}

function createDatabaseRow(job) {
  if (!job) return null;

  return {
    id: job.id,
    character_id: job.characterId,
    provider_id: job.providerId,
    model_id: job.modelId ?? null,
    status: job.status,
    prompt: job.prompt,
    result_storage_key: job.resultStorageKey ?? null,
    result_content_type: job.resultContentType ?? null,
    error_code: job.errorCode ?? null,
    error_message: job.errorMessage ?? null,
    attempt_count: job.attemptCount ?? 0,
    idempotency_key: null,
    metadata_json: null,
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
    started_at: null,
    completed_at: null
  };
}

function createEnvironment(overrides = {}, databaseJob = null) {
  return {
    DB: {
      prepare() {
        return {
          bind() {
            return this;
          },
          async first() {
            return createDatabaseRow(databaseJob);
          }
        };
      }
    },
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",
    AI: {
      async run() {
        throw new Error("Real AI must not be called in these tests.");
      }
    },
    IMAGE_STORAGE: {
      async put() {
        throw new Error("Real storage must not be called in these tests.");
      }
    },
    ...overrides
  };
}

function createSuccessfulDependencies(job, overrides = {}) {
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
      image: new Uint8Array([1, 2, 3, 4]),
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
      requestKey: "test-image-job-12-attempt-1",
      reservedAmountUsd: 0.05,
      budgetsReserved: 1
    }),

    settleImageJobBudget: async () => ({
      settled: true,
      updated: 1,
      actualCostUsd: 0.05
    }),

    releaseImageJobBudget: async () => ({
      released: true
    }),

    storeGeneratedImage: async ({
      key,
      contentType
    }) => ({
      stored: true,
      key,
      size: 4,
      contentType: contentType || "image/png"
    }),

    deleteStoredImage: async () => ({
      deleted: true
    }),

    ...overrides
  };
}

test("blocks processing while the real provider is disabled", async () => {
  const job = createJob();

  const result = await processImageJob({
    env: createEnvironment({}, job),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(
    result.reasons.some(
      reason => reason.code === "provider_disabled"
    )
  );
});

test("rejects a missing image job", async () => {
  const processor = createImageJobProcessor({
    getImageJob: async () => null
  });

  await assert.rejects(
    processor({
      env: createEnvironment(),
      jobId: 999
    }),
    /Image job not found/
  );
});

test("rejects an invalid database binding", async () => {
  const processor = createImageJobProcessor();

  await assert.rejects(
    processor({
      env: {},
      jobId: 12
    }),
    /valid Cloudflare D1 database/
  );
});

test("rejects unknown injected dependencies", () => {
  assert.throws(
    () => createImageJobProcessor({
      unknownDependency: async () => null
    }),
    /Unknown processor dependency/
  );
});

test("rejects non-function injected dependencies", () => {
  assert.throws(
    () => createImageJobProcessor({
      getImageJob: "not-a-function"
    }),
    /must be a function/
  );
});

test("processes a job successfully with mocked dependencies", async () => {
  const job = createJob();

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job)
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, true);
  assert.equal(result.status, "succeeded");
  assert.equal(result.job.id, job.id);
  assert.equal(result.job.status, "succeeded");
  assert.equal(result.job.attemptCount, 1);
  assert.equal(
    result.job.resultStorageKey,
    "image-jobs/12/attempt-1.png"
  );
  assert.equal(result.budget.settled, true);
  assert.equal(result.budget.settlements, 1);
  assert.equal(result.storage.stored, true);
  assert.equal(job.status, "succeeded");
});

test("does not start processing when budget reservation is denied", async () => {
  const job = createJob();
  let processingCalls = 0;
  let adapterCalls = 0;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      reserveImageJobBudget: async () => ({
        allowed: false,
        reserved: false,
        reason: "Budget limit reached."
      }),

      markImageJobProcessing: async () => {
        processingCalls++;
      },

      executeImageAdapter: async () => {
        adapterCalls++;
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(
    result.reasons.some(
      reason => reason.code === "budget_limit_reached"
    )
  );
  assert.equal(processingCalls, 0);
  assert.equal(adapterCalls, 0);
  assert.equal(job.status, "queued");
});

test("blocks processing when budget reservation throws", async () => {
  const job = createJob();
  let adapterCalls = 0;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      reserveImageJobBudget: async () => {
        throw new Error("Simulated budget failure.");
      },

      executeImageAdapter: async () => {
        adapterCalls++;
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(
    result.reasons.some(
      reason => reason.code === "budget_reservation_error"
    )
  );
  assert.equal(adapterCalls, 0);
});

test("fails safely when the image adapter throws", async () => {
  const job = createJob();
  let failureCalls = 0;
  let deleteCalls = 0;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      executeImageAdapter: async () => {
        throw new Error("Simulated image provider failure.");
      },

      markImageJobFailed: async ({ errorCode }) => {
        failureCalls++;
        job.status = "failed";
        job.errorCode = errorCode;

        return {
          job: { ...job }
        };
      },

      deleteStoredImage: async () => {
        deleteCalls++;
        return { deleted: true };
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "failed");
  assert.equal(job.status, "failed");
  assert.equal(
    job.errorCode,
    "IMAGE_JOB_PROCESSING_FAILED"
  );
  assert.equal(failureCalls, 1);
  assert.equal(deleteCalls, 0);
});

test("rejects an empty image returned by the adapter", async () => {
  const job = createJob();

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      executeImageAdapter: async () => ({
        image: new Uint8Array(0),
        contentType: "image/png"
      })
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "failed");
  assert.equal(job.status, "failed");
});

test("does not store an image when budget settlement is incomplete", async () => {
  const job = createJob();
  let storageCalls = 0;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      settleImageJobBudget: async () => ({
        settled: false,
        updated: 0
      }),

      storeGeneratedImage: async () => {
        storageCalls++;
        throw new Error("Storage must not be called.");
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "failed");
  assert.equal(storageCalls, 0);
  assert.equal(job.status, "failed");
});

test("does not call the adapter when readiness checks fail", async () => {
  const job = createJob();
  let adapterCalls = 0;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      inspectImageJobReadiness: () => ({
        ready: false,
        reasons: [
          {
            code: "test_not_ready",
            message: "Test readiness failure."
          }
        ]
      }),

      executeImageAdapter: async () => {
        adapterCalls++;
        return {
          image: new Uint8Array([1]),
          contentType: "image/png"
        };
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(
    result.reasons.some(
      reason => reason.code === "test_not_ready"
    )
  );
  assert.equal(adapterCalls, 0);
  assert.equal(job.status, "queued");
});


test("forwards the stored identity-aware prompt to the image adapter unchanged", async () => {
  const identityPrompt = [
    "CHARACTER IDENTITY REFERENCE",
    "Name: Ragnar",
    "Appearance: Silver hair, amber eyes and a distinctive scar.",
    "Backstory: Guardian of the northern realms.",
    "IDENTITY CONSISTENCY RULES"
  ].join("\\n");
  const job = createJob({ prompt: identityPrompt });
  let receivedPrompt = null;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      executeImageAdapter: async ({ prompt }) => {
        receivedPrompt = prompt;

        return {
          image: new Uint8Array([1, 2, 3, 4]),
          contentType: "image/png"
        };
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.status, "succeeded");
  assert.equal(receivedPrompt, identityPrompt);
});


test("does not re-run a job that is already processing", async () => {
  const job = createJob({
    status: "processing",
    attemptCount: 1
  });
  let adapterCalls = 0;
  let reservationReleaseCalls = 0;

  const processor = createImageJobProcessor(
    createSuccessfulDependencies(job, {
      markImageJobProcessing: async () => {
        throw new Error('Invalid image job transition from "processing".');
      },

      executeImageAdapter: async () => {
        adapterCalls++;
        throw new Error("The provider must not be called.");
      },

      releaseImageJobBudget: async () => {
        reservationReleaseCalls++;
        return { released: true };
      }
    })
  );

  const result = await processor({
    env: createEnvironment(),
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "conflict");
  assert.equal(result.job.status, "processing");
  assert.equal(adapterCalls, 0);
  assert.equal(reservationReleaseCalls, 1);
  assert.equal(job.attemptCount, 1);
});

console.log("Image job processor tests passed.");
console.log("All provider and storage dependencies were mocked.");
console.log("No real image model was executed.");
console.log("No paid image provider was activated.");
