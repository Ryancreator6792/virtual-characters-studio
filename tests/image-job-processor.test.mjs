
import test from "node:test";
import assert from "node:assert/strict";

import {
  processImageJob
} from "../src/ai/image-job-processor.js";

function createMockDatabase(job) {
  return {
    prepare(sql) {
      return {
        values: [],

        bind(...values) {
          this.values = values;
          return this;
        },

        async first() {
          if (sql.includes("FROM image_jobs")) {
            return job && job.id === Number(this.values[0])
              ? {
                  id: job.id,
                  character_id: job.characterId,
                  provider_id: job.providerId,
                  model_id: job.modelId ?? null,
                  status: job.status,
                  prompt: job.prompt,
                  result_storage_key: null,
                  result_content_type: null,
                  error_code: null,
                  error_message: null,
                  attempt_count: 0,
                  idempotency_key: null,
                  metadata_json: null,
                  created_at: "2026-01-01T00:00:00.000Z",
                  updated_at: "2026-01-01T00:00:00.000Z",
                  started_at: null,
                  completed_at: null
                }
              : null;
          }

          return null;
        }
      };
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
    ...overrides
  };
}

test("blocks processing while the image provider is disabled", async () => {
  let aiCalls = 0;
  let storageCalls = 0;

  const job = createJob();

  const env = {
    DB: createMockDatabase(job),
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",

    AI: {
      async run() {
        aiCalls++;
        throw new Error("AI must not be called.");
      }
    },

    IMAGE_STORAGE: {
      async put() {
        storageCalls++;
      }
    }
  };

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");

  assert.ok(
    result.reasons.some(
      reason => reason.code === "provider_disabled"
    )
  );

  assert.equal(aiCalls, 0);
  assert.equal(storageCalls, 0);
});

test("blocks processing when the processor kill switch is disabled", async () => {
  let aiCalls = 0;
  let storageCalls = 0;

  const job = createJob();

  const env = {
    DB: createMockDatabase(job),
    IMAGE_GENERATION_ENABLED: "true",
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
  };

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");

  assert.ok(
    result.reasons.some(
      reason => reason.code === "processor_disabled"
    )
  );

  assert.equal(aiCalls, 0);
  assert.equal(storageCalls, 0);
});

test("blocks processing when output storage is unavailable", async () => {
  let aiCalls = 0;

  const job = createJob();

  const env = {
    DB: createMockDatabase(job),
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",

    AI: {
      async run() {
        aiCalls++;
      }
    }
  };

  const result = await processImageJob({
    env,
    jobId: job.id
  });

  assert.equal(result.processed, false);
  assert.equal(result.status, "blocked");

  assert.ok(
    result.reasons.some(
      reason => reason.code === "storage_unavailable"
    )
  );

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

console.log("All image job processor tests passed.");
console.log("No real image model was executed.");
