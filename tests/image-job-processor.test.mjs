
import test from "node:test";
import assert from "node:assert/strict";

import {
  processImageJob
} from "../src/ai/image-job-processor.js";

function createMockDatabase(job, options = {}) {
  return {
    prepare(sql) {
      const statement = {
        values: [],

        bind(...values) {
          this.values = values;
          return this;
        },

        async first() {
          if (options.readError) {
            throw new Error("Simulated D1 read failure.");
          }

          if (sql.includes("FROM image_jobs")) {
            if (!job || job.id !== Number(this.values[0])) {
              return null;
            }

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
              created_at: "2026-01-01T00:00:00.000Z",
              updated_at: "2026-01-01T00:00:00.000Z",
              started_at: null,
              completed_at: null
            };
          }

          return null;
        }
      };

      return statement;
    }
  };
}

function createJob(overrides = {}) {
  return {
    id: 12,
    characterId: 1,
    providerId: "cloudflare_flux",
    modelId: null,
    status: "queued",
    prompt: "A detailed cinematic portrait of an original fantasy character.",
    attemptCount: 0,
    ...overrides
  };
}

function createSafeEnvironment(job, overrides = {}) {
  return {
    DB: createMockDatabase(job),
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",

    AI: {
      async run() {
        throw new Error("AI must not be called by blocked tests.");
      }
    },

    IMAGE_STORAGE: {
      async put() {
        throw new Error("Storage must not be called by blocked tests.");
      }
    },

    ...overrides
  };
}

test("blocks processing while the image provider is disabled", async () => {
  let aiCalls = 0;
  let storageCalls = 0;

  const job = createJob();

  const env = createSafeEnvironment(job, {
    AI: {
      async run() {
        aiCalls++;
      }
    },
    IMAGE_STORAGE: {
      async put() {
        storageCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "provider_disabled"
  ));
  assert.equal(aiCalls, 0);
  assert.equal(storageCalls, 0);
});

test("blocks processing when the processor kill switch is disabled", async () => {
  let aiCalls = 0;
  let storageCalls = 0;

  const job = createJob();

  const env = createSafeEnvironment(job, {
    IMAGE_JOB_PROCESSOR_ENABLED: "false",
    AI: {
      async run() {
        aiCalls++;
      }
    },
    IMAGE_STORAGE: {
      async put() {
        storageCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "processor_disabled"
  ));
  assert.equal(aiCalls, 0);
  assert.equal(storageCalls, 0);
});

test("blocks processing when output storage is unavailable", async () => {
  let aiCalls = 0;

  const job = createJob();

  const env = createSafeEnvironment(job, {
    IMAGE_STORAGE: undefined,
    AI: {
      async run() {
        aiCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "storage_unavailable"
  ));
  assert.equal(aiCalls, 0);
});

test("rejects a missing image job", async () => {
  const env = {
    DB: createMockDatabase(null)
  };

  await assert.rejects(
    processImageJob({
      env,
      jobId: 999
    }),
    /Image job not found/
  );
});

test("rejects an invalid database binding", async () => {
  await assert.rejects(
    processImageJob({
      env: {},
      jobId: 12
    }),
    /valid Cloudflare D1 database/
  );
});

test("does not continue when the initial D1 read fails", async () => {
  let aiCalls = 0;
  let storageCalls = 0;

  const job = createJob();

  const env = {
    DB: createMockDatabase(job, {
      readError: true
    }),
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",
    AI: {
      async run() {
        aiCalls++;
      }
    },
    IMAGE_STORAGE: {
      async put() {
        storageCalls++;
      }
    }
  };

  await assert.rejects(
    processImageJob({
      env,
      jobId: job.id
    }),
    /Simulated D1 read failure/
  );

  assert.equal(aiCalls, 0);
  assert.equal(storageCalls, 0);
});

test("blocks jobs that are not queued", async () => {
  let aiCalls = 0;

  const job = createJob({
    status: "processing"
  });

  const env = createSafeEnvironment(job, {
    AI: {
      async run() {
        aiCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "job_not_queued"
  ));
  assert.equal(aiCalls, 0);
});

test("blocks jobs with an invalid prompt", async () => {
  let aiCalls = 0;

  const job = createJob({
    prompt: "short"
  });

  const env = createSafeEnvironment(job, {
    AI: {
      async run() {
        aiCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "invalid_prompt"
  ));
  assert.equal(aiCalls, 0);
});

test("blocks image generation when the generation switch is disabled", async () => {
  let aiCalls = 0;

  const job = createJob();

  const env = createSafeEnvironment(job, {
    IMAGE_GENERATION_ENABLED: "false",
    AI: {
      async run() {
        aiCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "generation_disabled"
  ));
  assert.equal(aiCalls, 0);
});

test("blocks unknown image providers", async () => {
  let aiCalls = 0;

  const job = createJob({
    providerId: "unknown_provider"
  });

  const env = createSafeEnvironment(job, {
    AI: {
      async run() {
        aiCalls++;
      }
    }
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");
  assert.ok(result.reasons.some(
    reason => reason.code === "unknown_provider"
  ));
  assert.equal(aiCalls, 0);
});

test("reports an unavailable AI binding without calling a provider", async () => {
  const job = createJob();

  const env = createSafeEnvironment(job, {
    AI: undefined
  });

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");

  assert.ok(result.reasons.some(
    reason => reason.code === "provider_disabled"
  ));

  assert.ok(result.reasons.some(
    reason => reason.code === "ai_binding_unavailable"
  ));
});

console.log("All image job processor tests passed.");
console.log("No real image model was executed.");
console.log("No paid image provider was activated.");
  