
import test from "node:test";
import assert from "node:assert/strict";

import {
  createCharacterPortraitJob,
  getCharacterPortraitJob,
  listCharacterPortraitJobs,
  cancelCharacterPortraitJob
} from "../src/ai/image-job-service.js";

function createMockDatabase(character = {
  id: 1,
  name: "Astra",
  character_type: "Fantasy storyteller",
  description: "A cinematic fantasy heroine.",
  appearance: "Silver hair and luminous blue eyes.",
  personality: "Brave, intelligent and charismatic.",
  backstory: "A guardian from an ancient star kingdom.",
  voice_description: "Calm, resonant cinematic voice.",
  language: "English",
  target_audience: "Fantasy and science-fiction fans"
}) {
  const jobs = new Map();
  let nextId = 1;

  const db = {
    prepare(sql) {
      let bindings = [];

      return {
        bind(...values) {
          bindings = values;
          return this;
        },

        async first() {
          if (sql.includes("FROM characters")) {
            return character;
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

            if (
              !job ||
              !allowedStatuses.includes(job.status)
            ) {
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
  };

  return { db, jobs };
}

test("creates a character portrait job", async () => {
  const { db } = createMockDatabase();

  const result = await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  assert.equal(result.created, true);
  assert.equal(result.duplicate, false);
  assert.equal(result.job.characterId, 1);
  assert.equal(result.job.providerId, "cloudflare_flux");
  assert.equal(result.job.modelId, null);
  assert.equal(result.job.status, "queued");
});

test("uses the default provider and null model", async () => {
  const { db } = createMockDatabase();

  const result = await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  assert.equal(result.job.providerId, "cloudflare_flux");
  assert.equal(result.job.modelId, null);
});

test("rejects a missing character", async () => {
  const { db } = createMockDatabase(null);

  await assert.rejects(
    createCharacterPortraitJob({
      db,
      characterId: 1
    }),
    /Character not found/
  );
});

test("rejects an invalid database", async () => {
  await assert.rejects(
    createCharacterPortraitJob({
      db: null,
      characterId: 1
    }),
    /valid Cloudflare D1 database/
  );
});

test("rejects an invalid character ID", async () => {
  const { db } = createMockDatabase();

  await assert.rejects(
    createCharacterPortraitJob({
      db,
      characterId: 0
    }),
    /characterId must be a positive integer/
  );
});

test("rejects invalid metadata values", async () => {
  const { db } = createMockDatabase();

  await assert.rejects(
    createCharacterPortraitJob({
      db,
      characterId: 1,
      metadata: "invalid"
    }),
    /metadata must be a plain object or null/
  );

  await assert.rejects(
    createCharacterPortraitJob({
      db,
      characterId: 1,
      metadata: ["invalid"]
    }),
    /metadata must be a plain object or null/
  );

  await assert.rejects(
    createCharacterPortraitJob({
      db,
      characterId: 1,
      metadata: new Date()
    }),
    /metadata must be a plain object or null/
  );
});

test("accepts null metadata", async () => {
  const { db } = createMockDatabase();

  const result = await createCharacterPortraitJob({
    db,
    characterId: 1,
    metadata: null
  });

  assert.equal(result.created, true);
  assert.equal(result.job.metadata.characterName, "Astra");
  assert.equal(result.job.metadata.promptVersion, "portrait-v2-identity-reference");
  assert.equal(result.job.metadata.identitySchemaVersion, "1.0.0");
});

test("builds a prompt using character details", async () => {
  const { db } = createMockDatabase();

  const result = await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  const prompt = result.job.prompt;

  assert.match(prompt, /Astra/);
  assert.match(prompt, /cinematic fantasy heroine/);
  assert.match(prompt, /Silver hair and luminous blue eyes/);
  assert.match(prompt, /Brave, intelligent and charismatic/);
  assert.match(prompt, /A guardian from an ancient star kingdom/);
  assert.match(prompt, /Calm, resonant cinematic voice/);
  assert.match(prompt, /Primary language:/);
  assert.match(prompt, /English/);
  assert.match(prompt, /Hollywood fantasy and science-fiction/);
  assert.match(prompt, /IDENTITY CONSISTENCY RULES/);
});

test("generated metadata overrides conflicting input fields", async () => {
  const { db } = createMockDatabase();

  const result = await createCharacterPortraitJob({
    db,
    characterId: 1,
    metadata: {
      campaign: "test",
      characterName: "Wrong Name",
      promptVersion: "old-version"
    }
  });

  assert.equal(result.job.metadata.campaign, "test");
  assert.equal(result.job.metadata.characterName, "Astra");
  assert.equal(result.job.metadata.promptVersion, "portrait-v2-identity-reference");
  assert.equal(result.job.metadata.identitySchemaVersion, "1.0.0");
});

test("gets a portrait job by ID", async () => {
  const { db } = createMockDatabase();

  const created = await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  const result = await getCharacterPortraitJob({
    db,
    jobId: created.job.id
  });

  assert.equal(result.id, created.job.id);
  assert.equal(result.characterId, 1);
});

test("lists portrait jobs", async () => {
  const { db } = createMockDatabase();

  await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  const result = await listCharacterPortraitJobs({
    db,
    characterId: 1,
    limit: 10
  });

  assert.equal(result.length, 2);
});

test("cancels a queued portrait job", async () => {
  const { db } = createMockDatabase();

  const created = await createCharacterPortraitJob({
    db,
    characterId: 1
  });

  const result = await cancelCharacterPortraitJob({
    db,
    jobId: created.job.id
  });

  assert.equal(result.updated, true);
  assert.equal(result.job.status, "cancelled");
});
