
import test from "node:test";
import assert from "node:assert/strict";

import {
  createImageJob,
  getImageJob
} from "../src/ai/image-job-store.js";

import {
  markImageJobProcessing,
  markImageJobSucceeded,
  markImageJobFailed,
  cancelImageJob
} from "../src/ai/image-job-lifecycle.js";

function createMockD1() {
  const rows = [];
  let nextId = 1;

  function prepare(sql) {
    const normalized = sql.replace(/\s+/g, " ").trim();

    return {
      values: [],

      bind(...values) {
        this.values = values;
        return this;
      },

      async first() {
        if (normalized.includes("WHERE id = ?")) {
          return rows.find(
            row => row.id === this.values[0]
          ) ?? null;
        }

        if (normalized.includes("WHERE idempotency_key = ?")) {
          return rows.find(
            row => row.idempotency_key === this.values[0]
          ) ?? null;
        }

        throw new Error("Unsupported mock first query.");
      },

      async run() {
        const values = this.values;

        if (normalized.startsWith("INSERT INTO image_jobs")) {
          const [
            characterId,
            providerId,
            modelId,
            prompt,
            idempotencyKey,
            metadataJson
          ] = values;

          const now = new Date().toISOString();

          const row = {
            id: nextId++,
            character_id: characterId,
            provider_id: providerId,
            model_id: modelId,
            status: "queued",
            prompt,
            result_storage_key: null,
            result_content_type: null,
            error_code: null,
            error_message: null,
            attempt_count: 0,
            idempotency_key: idempotencyKey,
            metadata_json: metadataJson,
            created_at: now,
            updated_at: now,
            started_at: null,
            completed_at: null
          };

          rows.push(row);

          return {
            success: true,
            meta: {
              last_row_id: row.id,
              changes: 1
            }
          };
        }

        if (normalized.startsWith("UPDATE image_jobs")) {
          const statusMatch = normalized.match(
            /status IN \(([^)]+)\)/
          );

          if (!statusMatch) {
            throw new Error("Missing status condition in mock UPDATE.");
          }

          const statusCount = statusMatch[1]
            .split(",")
            .length;

          const idIndex = values.length - statusCount - 1;
          const id = values[idIndex];

          const allowedStatuses = values.slice(
            idIndex + 1
          );

          const current = rows.find(
            row => row.id === id
          );

          if (
            !current ||
            !allowedStatuses.includes(current.status)
          ) {
            return {
              success: true,
              meta: { changes: 0 }
            };
          }

          if (normalized.includes("status = 'processing'")) {
            current.status = "processing";
            current.attempt_count += 1;
            current.started_at = new Date().toISOString();
            current.completed_at = null;
            current.error_code = null;
            current.error_message = null;

          } else if (normalized.includes("status = 'succeeded'")) {
            current.status = "succeeded";
            current.result_storage_key = values[0];
            current.result_content_type = values[1];
            current.error_code = null;
            current.error_message = null;
            current.completed_at = new Date().toISOString();

          } else if (normalized.includes("status = 'failed'")) {
            current.status = "failed";
            current.error_code = values[0];
            current.error_message = values[1];
            current.completed_at = new Date().toISOString();

          } else if (normalized.includes("status = 'cancelled'")) {
            current.status = "cancelled";
            current.completed_at = new Date().toISOString();

          } else {
            throw new Error("Unsupported mock UPDATE query.");
          }

          current.updated_at = new Date().toISOString();

          return {
            success: true,
            meta: { changes: 1 }
          };
        }

        throw new Error("Unsupported mock run query.");
      }
    };
  }

  return { prepare };
}

async function createQueuedJob(db) {
  const result = await createImageJob({
    db,
    characterId: 1,
    providerId: "cloudflare_flux",
    modelId: "test-model",
    prompt: "A cinematic fantasy character portrait.",
    metadata: { test: true }
  });

  return result.job;
}

test("moves a queued job to processing", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  const result = await markImageJobProcessing({
    db,
    jobId: job.id
  });

  assert.equal(result.job.status, "processing");
  assert.equal(result.job.attemptCount, 1);
  assert.ok(result.job.startedAt);
  assert.equal(result.job.completedAt, null);
});

test("moves a processing job to succeeded", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await markImageJobProcessing({ db, jobId: job.id });

  const result = await markImageJobSucceeded({
    db,
    jobId: job.id,
    resultStorageKey: "characters/1/portrait.png",
    resultContentType: "image/png"
  });

  assert.equal(result.job.status, "succeeded");
  assert.equal(
    result.job.resultStorageKey,
    "characters/1/portrait.png"
  );
  assert.equal(result.job.resultContentType, "image/png");
  assert.ok(result.job.completedAt);
});

test("moves a processing job to failed and records the error", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await markImageJobProcessing({ db, jobId: job.id });

  const result = await markImageJobFailed({
    db,
    jobId: job.id,
    errorCode: "MODEL_ERROR",
    errorMessage: "Image provider failed."
  });

  assert.equal(result.job.status, "failed");
  assert.equal(result.job.errorCode, "MODEL_ERROR");
  assert.equal(result.job.errorMessage, "Image provider failed.");
  assert.ok(result.job.completedAt);
});

test("cancels a queued job", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  const result = await cancelImageJob({
    db,
    jobId: job.id
  });

  assert.equal(result.job.status, "cancelled");
  assert.ok(result.job.completedAt);
  assert.equal(result.job.attemptCount, 0);
});

test("does not cancel a job while image processing is active", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await markImageJobProcessing({ db, jobId: job.id });

  await assert.rejects(
    () => cancelImageJob({
      db,
      jobId: job.id
    }),
    /Invalid image job transition from "processing"/
  );

  const current = await getImageJob({ db, jobId: job.id });
  assert.equal(current.status, "processing");
  assert.equal(current.attemptCount, 1);
});

test("rejects processing a job more than once", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await markImageJobProcessing({ db, jobId: job.id });

  await assert.rejects(
    () => markImageJobProcessing({ db, jobId: job.id }),
    /Invalid image job transition/
  );
});

test("rejects succeeding a queued job", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await assert.rejects(
    () => markImageJobSucceeded({
      db,
      jobId: job.id,
      resultStorageKey: "result.png"
    }),
    /Invalid image job transition/
  );
});

test("rejects changing a terminal job", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await cancelImageJob({ db, jobId: job.id });

  await assert.rejects(
    () => markImageJobProcessing({ db, jobId: job.id }),
    /Invalid image job transition/
  );
});

test("rejects a missing job", async () => {
  const db = createMockD1();

  await assert.rejects(
    () => markImageJobProcessing({ db, jobId: 999 }),
    /Image job not found/
  );
});

test("rejects an empty result storage key", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await markImageJobProcessing({ db, jobId: job.id });

  await assert.rejects(
    () => markImageJobSucceeded({
      db,
      jobId: job.id,
      resultStorageKey: " "
    }),
    /resultStorageKey is required/
  );
});

test("rejects an empty failure message", async () => {
  const db = createMockD1();
  const job = await createQueuedJob(db);

  await markImageJobProcessing({ db, jobId: job.id });

  await assert.rejects(
    () => markImageJobFailed({
      db,
      jobId: job.id,
      errorCode: "ERROR",
      errorMessage: " "
    }),
    /errorMessage is required/
  );
});
