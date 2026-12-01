
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleImageOutputRoute
} from "../src/ai/image-output-route.js";

const TOKEN = "test-admin-token";

function createJob(overrides = {}) {
  return {
    id: 42,
    character_id: 7,
    provider_id: "test_provider",
    model_id: null,
    status: "succeeded",
    prompt: "Test image",
    result_storage_key: "image-jobs/42/attempt-1.png",
    result_content_type: "image/png",
    error_code: null,
    error_message: null,
    attempt_count: 1,
    idempotency_key: null,
    metadata_json: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:01:00.000Z",
    started_at: "2026-01-01T00:00:30.000Z",
    completed_at: "2026-01-01T00:01:00.000Z",
    ...overrides
  };
}

function createDatabase(job) {
  return {
    prepare(sql) {
      assert.match(sql, /FROM image_jobs/);

      return {
        bind(id) {
          assert.equal(Number(id), 42);

          return {
            async first() {
              return job;
            }
          };
        }
      };
    }
  };
}

function createStorage(object = {
  body: new Uint8Array([10, 20, 30, 40]),
  size: 4,
  httpMetadata: {
    contentType: "image/png"
  }
}) {
  return {
    async get(key) {
      assert.equal(key, "image-jobs/42/attempt-1.png");
      return object;
    }
  };
}

function createRequest({
  path = "/api/image-jobs/42/output",
  method = "GET",
  token = TOKEN
} = {}) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

function createEnv({
  job = createJob(),
  storage = createStorage(),
  token = TOKEN
} = {}) {
  return {
    ADMIN_API_TOKEN: token,
    DB: createDatabase(job),
    IMAGE_STORAGE: storage
  };
}

test("returns null for unrelated paths", async () => {
  const response = await handleImageOutputRoute(
    createRequest({ path: "/health" }),
    createEnv()
  );

  assert.equal(response, null);
});

test("rejects requests without authorization", async () => {
  const response = await handleImageOutputRoute(
    createRequest({ token: null }),
    createEnv()
  );

  assert.equal(response.status, 401);
});

test("rejects incorrect authorization tokens", async () => {
  const response = await handleImageOutputRoute(
    createRequest({ token: "wrong-token" }),
    createEnv()
  );

  assert.equal(response.status, 401);
});

test("rejects methods other than GET", async () => {
  const response = await handleImageOutputRoute(
    createRequest({ method: "POST" }),
    createEnv()
  );

  assert.equal(response.status, 405);
});

test("does not return output for jobs that are not successful", async () => {
  const response = await handleImageOutputRoute(
    createRequest(),
    createEnv({
      job: createJob({
        status: "processing",
        result_storage_key: null
      })
    })
  );

  assert.equal(response.status, 409);
});

test("returns 404 when the image job does not exist", async () => {
  const response = await handleImageOutputRoute(
    createRequest(),
    createEnv({ job: null })
  );

  assert.equal(response.status, 404);
});

test("returns 503 when image storage is unavailable", async () => {
  const response = await handleImageOutputRoute(
    createRequest(),
    createEnv({ storage: null })
  );

  assert.equal(response.status, 503);
});

test("returns 404 when the stored object is missing", async () => {
  const response = await handleImageOutputRoute(
    createRequest(),
    createEnv({
      storage: createStorage(null)
    })
  );

  assert.equal(response.status, 404);
});

test("returns the stored image with secure response headers", async () => {
  const response = await handleImageOutputRoute(
    createRequest(),
    createEnv()
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "image/png");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(response.headers.get("Content-Length"), "4");

  const bytes = new Uint8Array(await response.arrayBuffer());

  assert.deepEqual([...bytes], [10, 20, 30, 40]);
});

test("does not trust unsupported stored content types", async () => {
  const response = await handleImageOutputRoute(
    createRequest(),
    createEnv({
      storage: createStorage({
        body: new Uint8Array([1, 2]),
        size: 2,
        httpMetadata: {
          contentType: "text/html"
        }
      }),
      job: createJob({
        result_content_type: "image/webp"
      })
    })
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "image/webp");
});

console.log("Image output route tests passed.");
console.log("Only fake database and image storage were used.");
console.log("No real AI provider or paid storage was activated.");
