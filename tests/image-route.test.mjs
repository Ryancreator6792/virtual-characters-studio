import test from "node:test";
import assert from "node:assert/strict";

import {
  handleCharacterPortrait
} from "../src/ai/image-route.js";

const TOKEN = "test-admin-token";

function createMockDatabase({ characterExists = true } = {}) {
  let insertedJob = null;

  const character = {
    id: 7,
    name: "Ragnar",
    character_type: "Original fantasy character",
    description: "A cinematic fantasy storyteller.",
    appearance: "Dark braided hair and steel-blue eyes.",
    personality: "Strategic, calm and courageous.",
    backstory: "A guardian from an ancient northern kingdom.",
    voice_description: "Deep, calm cinematic voice.",
    language: "English",
    target_audience: "Fantasy and science-fiction fans"
  };

  return {
    get insertedJob() {
      return insertedJob;
    },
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

            if (sql.includes("FROM image_jobs") && sql.includes("WHERE id = ?")) {
              return insertedJob && insertedJob.id === Number(bindings[0])
                ? insertedJob
                : null;
            }

            return null;
          },
          async run() {
            if (sql.includes("INSERT INTO image_jobs")) {
              insertedJob = {
                id: 31,
                character_id: bindings[0],
                provider_id: bindings[1],
                model_id: bindings[2],
                status: "queued",
                prompt: bindings[3],
                result_storage_key: null,
                result_content_type: null,
                error_code: null,
                error_message: null,
                attempt_count: 0,
                idempotency_key: bindings[4],
                metadata_json: bindings[5],
                created_at: "2026-12-13T00:00:00.000Z",
                updated_at: "2026-12-13T00:00:00.000Z",
                started_at: null,
                completed_at: null
              };
              return { success: true, meta: { last_row_id: insertedJob.id } };
            }

            throw new Error("Unexpected SQL run operation.");
          }
        };
      }
    }
  };
}

function makeRequest({ method = "POST", token = TOKEN } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  return new Request("https://example.com/api/characters/7/portrait", {
    method,
    headers
  });
}

function createEnv(db, extra = {}) {
  return {
    DB: db,
    ADMIN_API_TOKEN: TOKEN,
    IMAGE_GENERATION_ENABLED: "false",
    ...extra
  };
}

test("legacy portrait endpoint creates a queued identity-aware Image Job only", async () => {
  const mock = createMockDatabase();
  const { db } = mock;
  let aiCalls = 0;
  const env = createEnv(db, {
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("AI must not run while creating a portrait job.");
      }
    }
  });

  const response = await handleCharacterPortrait(makeRequest(), env, "7");
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.created, true);
  assert.equal(body.job.status, "queued");
  assert.equal(body.job.characterId, 7);
  assert.match(body.job.prompt, /Ragnar/);
  assert.match(body.job.prompt, /ancient northern kingdom/);
  assert.match(body.job.prompt, /IDENTITY CONSISTENCY RULES/);
  assert.equal(mock.insertedJob.status, "queued");
  assert.equal(aiCalls, 0);
});

test("legacy portrait endpoint queues a job while image generation is disabled", async () => {
  const { db } = createMockDatabase();

  const response = await handleCharacterPortrait(
    makeRequest(),
    createEnv(db, { IMAGE_GENERATION_ENABLED: "false" }),
    "7"
  );

  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.job.status, "queued");
});

test("rejects requests without admin authorization", async () => {
  const response = await handleCharacterPortrait(
    makeRequest({ token: null }),
    createEnv(null),
    "7"
  );

  assert.equal(response.status, 401);
});

test("rejects unsupported methods", async () => {
  const { db } = createMockDatabase();

  const response = await handleCharacterPortrait(
    makeRequest({ method: "GET" }),
    createEnv(db),
    "7"
  );

  assert.equal(response.status, 405);
});

test("returns 503 when the database is unavailable", async () => {
  const response = await handleCharacterPortrait(
    makeRequest(),
    createEnv(null),
    "7"
  );

  assert.equal(response.status, 503);
});

test("returns 404 when the character does not exist", async () => {
  const { db } = createMockDatabase({ characterExists: false });

  const response = await handleCharacterPortrait(
    makeRequest(),
    createEnv(db),
    "999"
  );

  assert.equal(response.status, 404);
  const body = await response.json();
  assert.equal(body.error, "Character not found.");
});
