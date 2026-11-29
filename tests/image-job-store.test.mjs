
import test from "node:test";
import assert from "node:assert/strict";

import {
  createImageJob,
  getImageJob,
  listImageJobs
} from "../src/ai/image-job-store.js";

function createMockD1() {
  const rows = [];
  let nextId = 1;

  function makeRow(values) {
    const now = new Date().toISOString();

    return {
      id: nextId++,
      character_id: values.characterId,
      provider_id: values.providerId,
      model_id: values.modelId,
      status: "queued",
      prompt: values.prompt,
      result_storage_key: null,
      result_content_type: null,
      error_code: null,
      error_message: null,
      attempt_count: 0,
      idempotency_key: values.idempotencyKey,
      metadata_json: values.metadataJson,
      created_at: now,
      updated_at: now,
      started_at: null,
      completed_at: null
    };
  }

  function prepare(sql) {
    const normalized = sql.replace(/\s+/g, " ").trim();

    return {
      values: [],

      bind(...values) {
        this.values = values;
        return this;
      },

      async first() {
        if (
          normalized.includes("WHERE idempotency_key = ?")
        ) {
          return rows.find(
            (row) => row.idempotency_key === this.values[0]
          ) ?? null;
        }

        if (normalized.includes("WHERE id = ?")) {
          return rows.find(
            (row) => row.id === this.values[0]
          ) ?? null;
        }

        throw new Error(`Unsupported mock first() query: ${normalized}`);
      },

      async run() {
        if (!normalized.startsWith("INSERT INTO image_jobs")) {
          throw new Error(`Unsupported mock run() query: ${normalized}`);
        }

        const [
          characterId,
          providerId,
          modelId,
          prompt,
          idempotencyKey,
          metadataJson
        ] = this.values;

        if (
          idempotencyKey !== null &&
          rows.some((row) => row.idempotency_key === idempotencyKey)
        ) {
          throw new Error("UNIQUE constraint failed: image_jobs.idempotency_key");
        }

        const row = makeRow({
          characterId,
          providerId,
          modelId,
          prompt,
          idempotencyKey,
          metadataJson
        });

        rows.push(row);

        return {
          success: true,
          meta: {
            last_row_id: row.id,
            changes: 1
          }
        };
      },

      async all() {
        if (!normalized.includes("FROM image_jobs")) {
          throw new Error(`Unsupported mock all() query: ${normalized}`);
        }

        let result = [...rows];
        let valueIndex = 0;

        if (normalized.includes("character_id = ?")) {
          const characterId = this.values[valueIndex++];
          result = result.filter(
            (row) => row.character_id === characterId
          );
        }

        if (normalized.includes("status = ?")) {
          const status = this.values[valueIndex++];
          result = result.filter(
            (row) => row.status === status
          );
        }

        result.sort((a, b) => {
          const dateDifference =
            b.created_at.localeCompare(a.created_at);

          return dateDifference || b.id - a.id;
        });

        const limit = this.values[valueIndex];
        result = result.slice(0, limit);

        return {
          success: true,
          results: result
        };
      }
    };
  }

  return {
    prepare,
    _rows: rows
  };
}

function validJobInput(overrides = {}) {
  return {
    db: createMockD1(),
    characterId: 1,
    providerId: "cloudflare_flux",
    modelId: "test-image-model",
    prompt: "A cinematic portrait of a fantasy character.",
    idempotencyKey: null,
    metadata: {
      source: "automated-test"
    },
    ...overrides
  };
}

test("creates a new image job with queued status", async () => {
  const input = validJobInput();

  const result = await createImageJob(input);

  assert.equal(result.created, true);
  assert.equal(result.duplicate, false);
  assert.equal(result.job.status, "queued");
  assert.equal(result.job.characterId, 1);
  assert.equal(result.job.providerId, "cloudflare_flux");
  assert.equal(result.job.modelId, "test-image-model");
  assert.equal(
    result.job.prompt,
    "A cinematic portrait of a fantasy character."
  );
  assert.deepEqual(result.job.metadata, {
    source: "automated-test"
  });
  assert.equal(result.job.attemptCount, 0);
});

test("retrieves an existing image job by ID", async () => {
  const input = validJobInput();

  const created = await createImageJob(input);

  const retrieved = await getImageJob({
    db: input.db,
    jobId: created.job.id
  });

  assert.deepEqual(retrieved, created.job);
});

test("returns null when an image job does not exist", async () => {
  const db = createMockD1();

  const result = await getImageJob({
    db,
    jobId: 999
  });

  assert.equal(result, null);
});

test("lists image jobs and filters by character ID", async () => {
  const db = createMockD1();

  await createImageJob({
    ...validJobInput({ db }),
    characterId: 1,
    idempotencyKey: "character-one-job"
  });

  await createImageJob({
    ...validJobInput({ db }),
    characterId: 2,
    idempotencyKey: "character-two-job"
  });

  const result = await listImageJobs({
    db,
    characterId: 1
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].characterId, 1);
});

test("filters image jobs by status", async () => {
  const db = createMockD1();

  await createImageJob({
    ...validJobInput({ db }),
    idempotencyKey: "queued-job"
  });

  const result = await listImageJobs({
    db,
    status: "queued"
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].status, "queued");
});

test("rejects an invalid image job status filter", async () => {
  const db = createMockD1();

  await assert.rejects(
    () => listImageJobs({
      db,
      status: "unknown"
    }),
    /Invalid image job status/
  );
});

test("rejects an invalid character ID", async () => {
  const input = validJobInput({
    characterId: 0
  });

  await assert.rejects(
    () => createImageJob(input),
    /characterId must be a positive integer/
  );
});

test("rejects an empty prompt", async () => {
  const input = validJobInput({
    prompt: "   "
  });

  await assert.rejects(
    () => createImageJob(input),
    /prompt is required/
  );
});

test("rejects an invalid database binding", async () => {
  await assert.rejects(
    () => createImageJob({
      ...validJobInput(),
      db: null
    }),
    /valid Cloudflare D1 database is required/
  );
});

test("does not create a duplicate job with the same idempotency key", async () => {
  const db = createMockD1();

  const first = await createImageJob({
    ...validJobInput({ db }),
    idempotencyKey: "same-request-key"
  });

  const second = await createImageJob({
    ...validJobInput({ db }),
    idempotencyKey: "same-request-key"
  });

  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.job.id, first.job.id);
  assert.equal(db._rows.length, 1);
});

test("limits the maximum number of listed jobs to 100", async () => {
  const db = createMockD1();

  for (let index = 0; index < 105; index++) {
    await createImageJob({
      ...validJobInput({ db }),
      idempotencyKey: `limit-test-${index}`
    });
  }

  const result = await listImageJobs({
    db,
    limit: 500
  });

  assert.equal(result.length, 100);
});
