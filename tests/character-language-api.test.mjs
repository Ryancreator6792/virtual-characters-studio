
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const SUPPORTED_CONTENT_LANGUAGES = [
  "English",
  "Spanish",
  "Portuguese (Brazil)",
  "German",
  "French",
  "Russian",
  "Persian",
  "Arabic",
  "Turkish",
  "Chinese (Simplified)"
];

function createMockDatabase() {
  const characters = new Map();
  const profiles = new Map();
  let nextId = 1;

  const db = {
    prepare(sql) {
      let values = [];

      return {
        bind(...bindings) {
          values = bindings;
          return this;
        },

        async first() {
          if (sql.includes("FROM projects")) {
            return values[0] === 1 ? { id: 1 } : null;
          }

          if (sql.includes("FROM characters c")) {
            const id = Number(values[0]);
            const character = characters.get(id);

            if (!character) return null;

            return {
              ...character,
              ...(profiles.get(id) || {})
            };
          }

          return null;
        },

        async all() {
          if (sql.includes("FROM characters c")) {
            return {
              results: [...characters.values()]
                .sort((a, b) => b.id - a.id)
                .map(character => ({
                  ...character,
                  ...(profiles.get(character.id) || {})
                }))
            };
          }

          return { results: [] };
        },

        async run() {
          if (sql.includes("INSERT INTO characters")) {
            const [
              projectId,
              name,
              characterType,
              description,
              status
            ] = values;

            const id = nextId++;

            characters.set(id, {
              id,
              project_id: projectId,
              name,
              character_type: characterType,
              description,
              status,
              created_at: "2026-12-10T00:00:00.000Z"
            });

            return {
              success: true,
              meta: { last_row_id: id, changes: 1 }
            };
          }

          if (sql.includes("INSERT INTO character_profiles")) {
            const columnsMatch = sql.match(
              /character_profiles\s*\(\s*character_id\s*,\s*([\s\S]*?)\s*\)\s*VALUES/i
            );

            if (!columnsMatch) {
              throw new Error("Unexpected profile insert SQL.");
            }

            const columns = columnsMatch[1]
              .split(",")
              .map(column => column.trim());

            const characterId = Number(values[0]);
            const profile = {
              ...(profiles.get(characterId) || {})
            };

            columns.forEach((column, index) => {
              profile[column] = values[index + 1];
            });

            profiles.set(characterId, profile);

            return {
              success: true,
              meta: { changes: 1 }
            };
          }

          throw new Error(`Unexpected SQL run: ${sql}`);
        }
      };
    }
  };

  return db;
}

function makeRequest(path, {
  method = "GET",
  body,
  token = "test-admin-token"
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

function createEnv(DB) {
  return {
    DB,
    ADMIN_API_TOKEN: "test-admin-token"
  };
}

function validCharacterFields(name) {
  return {
    project_id: 1,
    name,
    character_type: "AI storyteller",
    description: "A character created for language persistence testing."
  };
}

test("All ten supported content languages can be saved and retrieved", async () => {
  const DB = createMockDatabase();

  for (const language of SUPPORTED_CONTENT_LANGUAGES) {
    const response = await worker.fetch(
      makeRequest("/api/characters", {
        method: "POST",
        body: {
          ...validCharacterFields(`Character ${language}`),
          status: "draft",
          profile: { language }
        }
      }),
      createEnv(DB),
      {}
    );

    const result = await response.json();

    assert.equal(
      response.status,
      201,
      `Creation failed for ${language}: ${JSON.stringify(result)}`
    );

    assert.equal(result.success, true);
    assert.equal(result.character.language, language);
  }

  const listResponse = await worker.fetch(
    makeRequest("/api/characters"),
    createEnv(DB),
    {}
  );

  const listResult = await listResponse.json();

  assert.equal(listResponse.status, 200);
  assert.equal(listResult.total, 10);

  const returnedLanguages = listResult.characters
    .map(character => character.language);

  for (const language of SUPPORTED_CONTENT_LANGUAGES) {
    assert.ok(
      returnedLanguages.includes(language),
      `Character list is missing ${language}`
    );
  }
});

test("Character language can be updated and retrieved", async () => {
  const DB = createMockDatabase();

  const created = await worker.fetch(
    makeRequest("/api/characters", {
      method: "POST",
      body: {
        ...validCharacterFields("Language Test"),
        profile: {
          language: "English"
        }
      }
    }),
    createEnv(DB),
    {}
  );

  const createdResult = await created.json();

  assert.equal(created.status, 201);

  const characterId = createdResult.character.id;

  const updated = await worker.fetch(
    makeRequest(`/api/characters/${characterId}`, {
      method: "PATCH",
      body: {
        profile: {
          language: "Turkish"
        }
      }
    }),
    createEnv(DB),
    {}
  );

  const updatedResult = await updated.json();

  assert.equal(updated.status, 200);
  assert.equal(updatedResult.success, true);
  assert.equal(updatedResult.character.language, "Turkish");
});

test("Rejects non-string content language values", async () => {
  const DB = createMockDatabase();

  const response = await worker.fetch(
    makeRequest("/api/characters", {
      method: "POST",
      body: {
        ...validCharacterFields("Invalid Language"),
        profile: {
          language: 123
        }
      }
    }),
    createEnv(DB),
    {}
  );

  const result = await response.json();

  assert.equal(response.status, 400);
  assert.match(result.error, /language must be a string/);
});

test("Character creation still requires admin authorization", async () => {
  const DB = createMockDatabase();

  const response = await worker.fetch(
    makeRequest("/api/characters", {
      method: "POST",
      token: null,
      body: {
        ...validCharacterFields("Unauthorized Character"),
        profile: {
          language: "English"
        }
      }
    }),
    createEnv(DB),
    {}
  );

  assert.equal(response.status, 401);
});

console.log("Character language API tests passed.");
console.log("All ten supported content languages verified.");
console.log("Language creation, listing and updating verified.");
console.log("Invalid language types and admin authorization verified.");
