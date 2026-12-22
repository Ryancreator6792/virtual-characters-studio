
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleImageJobRoutes
} from "../src/ai/image-job-route.js";

function createMockDatabase({ characterExists = true } = {}) {
  const jobs = new Map();
  let nextId = 1;

  const character = {
    id: 1,
    name: "Astra",
    description: "A cinematic fantasy heroine.",
    appearance: "Silver hair and blue eyes.",
    personality: "Brave and charismatic."
  };

  return {
    jobs,

    db: {
      prepare(sql) {
        let bindings = [];

        return {
          bind(...values) {
            bindings = values;
            return this;
          },

          async first() {
            if (sql.includes("FROM characters")) {
              return characterExists ? character : null;
            }

            if (sql.includes("FROM image_jobs")) {
              if (sql.includes("idempotency_key = ?")) {
                return [...jobs.values()].find(
                  job => job.idempotency_key === bindings[0]
                ) ?? null;
              }

              if (sql.includes("WHERE id = ?")) {
                return jobs.get(Number(bindings[0])) ?? null;
              }
            }

            return null;
          },

          async run() {
            if (sql.includes("INSERT INTO image_jobs")) {
              const [
                characterId,
                providerId,
                modelId,
                prompt,
                idempotencyKey,
                metadataJson
              ] = bindings;

              const id = nextId++;

              jobs.set(id, {
                id,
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
                created_at: "2026-01-01T00:00:00.000Z",
                updated_at: "2026-01-01T00:00:00.000Z",
                started_at: null,
                completed_at: null
              });

              return {
                success: true,
                meta: {
                  last_row_id: id,
                  changes: 1
                }
              };
            }

            if (sql.includes("UPDATE image_jobs")) {
              const id = Number(bindings.at(-2));
              const allowedStatuses = bindings.slice(-1);
              const job = jobs.get(id);

              if (!job || !allowedStatuses.includes(job.status)) {
                return {
                  success: true,
                  meta: { changes: 0 }
                };
              }

              job.status = "cancelled";
              job.completed_at = "2026-01-01T00:01:00.000Z";
              job.updated_at = job.completed_at;

              return {
                success: true,
                meta: { changes: 1 }
              };
            }

            throw new Error("Unexpected SQL run operation.");
          },

          async all() {
            if (sql.includes("FROM image_jobs")) {
              let results = [...jobs.values()];

              if (sql.includes("character_id = ?")) {
                results = results.filter(
                  job => job.character_id === bindings[0]
                );
              }

              if (sql.includes("status = ?")) {
                results = results.filter(
                  job => job.status === bindings[bindings.length - 2]
                );
              }

              return { results };
            }

            return { results: [] };
          }
        };
      }
    }
  };
}

function makeRequest(path, {
  method = "GET",
  token = "test-admin-token",
  body
} = {}) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function createEnv(db) {
  return {
    DB: db,
    ADMIN_API_TOKEN: "test-admin-token"
  };
}

async function responseJson(response) {
  return response.json();
}

test("returns null for unrelated routes", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/health"),
    createEnv(null)
  );

  assert.equal(response, null);
});

test("rejects requests without admin authorization", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      token: null
    }),
    createEnv(null)
  );

  assert.equal(response.status, 401);
});

test("rejects an incorrect admin token", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      token: "wrong-token"
    }),
    createEnv(null)
  );

  assert.equal(response.status, 401);
});

test("returns 503 when the database is unavailable", async () => {
  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs"),
    createEnv(null)
  );

  assert.equal(response.status, 503);
});

test("rejects invalid JSON bodies", async () => {
  const request = new Request(
    "https://example.com/api/image-jobs",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-admin-token",
        "Content-Type": "application/json"
      },
      body: "{invalid-json"
    }
  );

  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    request,
    createEnv(db)
  );

  assert.equal(response.status, 400);
});

test("creates a queued job without generating an image", async () => {
  const { db, jobs } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: {
        characterId: 1
      }
    }),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.created, true);
  assert.equal(body.job.status, "queued");
  assert.equal(jobs.size, 1);
});

test("returns 404 when the character does not exist", async () => {
  const { db, jobs } = createMockDatabase({
    characterExists: false
  });

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: {
        characterId: 999
      }
    }),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 404);
  assert.equal(body.error, "Character not found.");
  assert.equal(jobs.size, 0);
});

test("gets a job by ID", async () => {
  const { db } = createMockDatabase();

  const created = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: { characterId: 1 }
    }),
    createEnv(db)
  );

  const createdBody = await responseJson(created);

  const response = await handleImageJobRoutes(
    makeRequest(`/api/image-jobs/${createdBody.job.id}`),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.job.id, createdBody.job.id);
});

test("returns 404 for a missing job", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs/999"),
    createEnv(db)
  );

  assert.equal(response.status, 404);
});

test("lists image jobs", async () => {
  const { db } = createMockDatabase();

  await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: { characterId: 1 }
    }),
    createEnv(db)
  );

  await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: { characterId: 1 }
    }),
    createEnv(db)
  );

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs?characterId=1&limit=10"),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(body.total, 2);
  assert.equal(body.jobs.length, 2);
});

test("cancels a queued job", async () => {
  const { db } = createMockDatabase();

  const created = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: { characterId: 1 }
    }),
    createEnv(db)
  );

  const createdBody = await responseJson(created);

  const response = await handleImageJobRoutes(
    makeRequest(`/api/image-jobs/${createdBody.job.id}/cancel`, {
      method: "POST"
    }),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.job.status, "cancelled");
});

test("rejects unsupported methods on a matched route", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "DELETE"
    }),
    createEnv(db)
  );

  assert.equal(response.status, 405);
});

test("rejects an invalid image job status filter", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs?status=unknown"),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 400);
  assert.equal(body.error, "Invalid image job status.");
});

test("rejects an invalid image job list limit", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs?limit=0"),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 400);
  assert.equal(
    body.error,
    "limit must be a positive integer."
  );
});

test("rejects an invalid character ID filter", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs?characterId=invalid"),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 400);
  assert.equal(
    body.error,
    "characterId must be a positive integer."
  );
});

test("rejects a non-numeric image job list limit", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/image-jobs?limit=abc"),
    createEnv(db)
  );

  const body = await responseJson(response);

  assert.equal(response.status, 400);
  assert.equal(
    body.error,
    "limit must be a positive integer."
  );
});


test("requires admin authorization for reconciliation inspection", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/admin/image-jobs/reconciliation", {
      token: null
    }),
    createEnv(db)
  );

  assert.equal(response.status, 401);
});

test("rejects invalid stale age thresholds", async () => {
  const { db } = createMockDatabase();

  const response = await handleImageJobRoutes(
    makeRequest("/api/admin/image-jobs/reconciliation?staleAfterMinutes=0"),
    createEnv(db)
  );

  assert.equal(response.status, 400);
});

test("reports stale processing jobs without changing or exposing prompts", async () => {
  const { db, jobs } = createMockDatabase();

  const created = await handleImageJobRoutes(
    makeRequest("/api/image-jobs", {
      method: "POST",
      body: { characterId: 1 }
    }),
    createEnv(db)
  );
  const createdBody = await responseJson(created);
  const row = jobs.get(createdBody.job.id);

  row.status = "processing";
  row.attempt_count = 1;
  row.started_at = "2020-01-01T00:00:00.000Z";
  row.updated_at = "2020-01-01T00:00:00.000Z";

  const response = await handleImageJobRoutes(
    makeRequest("/api/admin/image-jobs/reconciliation?staleAfterMinutes=15"),
    createEnv(db)
  );
  const body = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.mode, "read_only");
  assert.equal(body.automaticRecovery, false);
  assert.equal(body.providerExecution, false);
  assert.equal(body.processingJobsScanned, 1);
  assert.equal(body.staleCount, 1);
  assert.equal(body.jobs[0].id, createdBody.job.id);
  assert.equal(body.jobs[0].status, "processing");
  assert.equal(body.jobs[0].stale, true);
  assert.equal(Object.hasOwn(body.jobs[0], "prompt"), false);
  assert.equal(row.status, "processing");
});
