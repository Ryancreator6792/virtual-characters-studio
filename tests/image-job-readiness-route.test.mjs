
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleImageJobReadinessRoute
} from "../src/ai/image-job-readiness-route.js";

const adminToken = "test-admin-token";

function createMockDatabase(job = null) {
  return {
    prepare(sql) {
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async first() {
          if (sql.includes("FROM image_jobs")) {
            if (job && job.id === Number(values[0])) {
              return {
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
              };
            }
          }

          return null;
        }
      };
    }
  };
}

function makeRequest(path, method = "GET", token = adminToken) {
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
    ADMIN_API_TOKEN: adminToken,
    IMAGE_GENERATION_ENABLED: "false",
    ...overrides
  };
}

function createQueuedJob() {
  return {
    id: 7,
    characterId: 1,
    providerId: "cloudflare_flux",
    status: "queued",
    prompt: "A detailed cinematic portrait of an original fantasy character."
  };
}

test("returns null for unrelated routes", async () => {
  const response = await handleImageJobReadinessRoute(
    makeRequest("/health"),
    createEnv(null)
  );

  assert.equal(response, null);
});

test("rejects readiness inspection without authorization", async () => {
  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/7/readiness", "GET", null),
    createEnv(null)
  );

  assert.equal(response.status, 401);
});

test("rejects unsupported methods", async () => {
  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/7/readiness", "POST"),
    createEnv(null)
  );

  assert.equal(response.status, 405);
});

test("returns 503 when database is unavailable", async () => {
  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/7/readiness"),
    createEnv(null)
  );

  assert.equal(response.status, 503);
});

test("returns 404 for a missing job", async () => {
  const db = createMockDatabase(null);

  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/999/readiness"),
    createEnv(db)
  );

  assert.equal(response.status, 404);
});

test("reports disabled generation and provider without executing a job", async () => {
  const job = createQueuedJob();
  const db = createMockDatabase(job);

  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/7/readiness"),
    createEnv(db)
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.job.id, 7);
  assert.equal(body.job.status, "queued");
  assert.equal(body.readiness.ready, false);

  const reasonCodes = body.readiness.reasons.map(
    reason => reason.code
  );

  assert.ok(reasonCodes.includes("generation_disabled"));
  assert.ok(reasonCodes.includes("provider_disabled"));

  assert.equal(job.status, "queued");
});

test("reports missing R2 storage through the readiness API", async () => {
  const job = createQueuedJob();
  const db = createMockDatabase(job);

  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/7/readiness"),
    createEnv(db, {
      IMAGE_GENERATION_ENABLED: "true",
      IMAGE_STORAGE: undefined
    })
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.readiness.ready, false);
  assert.ok(
    body.readiness.reasons.some(
      reason => reason.code === "storage_unavailable"
    )
  );
  assert.equal(job.status, "queued");
});

test("does not report readiness when the job is not queued", async () => {
  const job = {
    ...createQueuedJob(),
    status: "processing"
  };

  const db = createMockDatabase(job);

  const response = await handleImageJobReadinessRoute(
    makeRequest("/api/image-jobs/7/readiness"),
    createEnv(db, {
      IMAGE_GENERATION_ENABLED: "true"
    })
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.readiness.ready, false);

  assert.ok(
    body.readiness.reasons.some(
      reason => reason.code === "job_not_queued"
    )
  );
});

console.log("Image job readiness route tests passed.");
console.log("No image provider was executed.");
