
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleImageJobRoutes
} from "../src/ai/image-job-route.js";

function createDatabase() {
  const job = {
    id: 12,
    character_id: 7,
    provider_id: "cloudflare_flux",
    model_id: null,
    status: "queued",
    prompt: "A cinematic portrait of an original fantasy character with detailed lighting and realistic textures.",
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
  };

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
            return Number(this.values[0]) === job.id
              ? job
              : null;
          }

          return null;
        }
      };
    }
  };
}

function makeRequest(path, {
  method = "POST",
  token = "test-admin-token"
} = {}) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

function createEnv(db, overrides = {}) {
  return {
    DB: db,
    ADMIN_API_TOKEN: "test-admin-token",
    IMAGE_GENERATION_ENABLED: "false",
    IMAGE_JOB_PROCESSOR_ENABLED: "false",
    ...overrides
  };
}

test("rejects image processing without admin authorization", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs/12/process", {
      token: null
    }),
    createEnv(createDatabase())
  );

  assert.equal(response.status, 401);

  const body = await response.json();

  assert.equal(body.error, "Unauthorized.");
});

test("blocks processing when the processor kill switch is disabled", async () => {
  let aiCalls = 0;
  let storageCalls = 0;

  const env = createEnv(createDatabase(), {
    AI: {
      async run() {
        aiCalls++;
        throw new Error("AI must not run.");
      }
    },

    IMAGE_STORAGE: {
      async put() {
        storageCalls++;
      }
    }
  });

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs/12/process"),
    env
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, false);
  assert.equal(body.processed, false);
  assert.equal(body.status, "blocked");

  assert.ok(
    body.reasons.some(
      reason => reason.code === "processor_disabled"
    )
  );

  assert.equal(aiCalls, 0);
  assert.equal(storageCalls, 0);
});

test("returns 404 when the requested image job does not exist", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs/999/process"),
    createEnv(createDatabase())
  );

  assert.equal(response.status, 404);

  const body = await response.json();

  assert.equal(body.error, "Image job not found.");
});

test("rejects unsupported methods on the process endpoint", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs/12/process", {
      method: "GET"
    }),
    createEnv(createDatabase())
  );

  assert.equal(response.status, 405);
});

console.log("All image job process route tests passed.");
console.log("No real image model was executed.");
