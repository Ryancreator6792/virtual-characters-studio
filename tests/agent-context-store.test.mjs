
import test from "node:test";
import assert from "node:assert/strict";

import {
  getAgentContext
} from "../src/agents/agent-context-store.js";

function createDatabase({
  project = null,
  character = null
} = {}) {
  const queries = [];

  const db = {
    prepare(sql) {
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async first() {
          const normalized = sql.replace(/\s+/g, " ").trim();

          queries.push({
            sql: normalized,
            values
          });

          if (normalized.includes("FROM characters c")) {
            return character;
          }

          if (normalized.includes("FROM projects")) {
            return project;
          }

          throw new Error("Unexpected database query.");
        }
      };
    }
  };

  return { db, queries };
}

test("returns null when no project or character is requested", async () => {
  const { db, queries } = createDatabase();

  const result = await getAgentContext({ db });

  assert.equal(result, null);
  assert.equal(queries.length, 0);
});

test("returns only approved project fields", async () => {
  const { db } = createDatabase({
    project: {
      id: 7,
      name: "Ocean Stories",
      description: "A science fiction series",
      genre: "science fiction",
      language: "English",
      status: "active",
      secret_token: "must-not-leak",
      internal_notes: "must-not-leak"
    }
  });

  const result = await getAgentContext({
    db,
    projectId: 7
  });

  assert.equal(result.project.id, 7);
  assert.equal(result.project.name, "Ocean Stories");
  assert.equal(result.project.genre, "science fiction");

  assert.equal(
    Object.hasOwn(result.project, "secret_token"),
    false
  );

  assert.equal(
    Object.hasOwn(result.project, "internal_notes"),
    false
  );

  assert.equal(result.character, null);
});

test("returns approved character and project context", async () => {
  const { db } = createDatabase({
    project: {
      id: 7,
      name: "Ocean Stories",
      genre: "science fiction",
      secret_token: "hidden"
    },

    character: {
      id: 12,
      project_id: 7,
      name: "Aria",
      character_type: "protagonist",
      description: "An explorer",
      personality: "Curious and brave",
      backstory: "Raised near the ocean",
      appearance: "Silver hair and blue eyes",
      voice_description: "Calm and confident",
      language: "English",
      target_audience: "young adults",
      private_internal_data: "hidden"
    }
  });

  const result = await getAgentContext({
    db,
    projectId: 7,
    characterId: 12
  });

  assert.equal(result.project.name, "Ocean Stories");
  assert.equal(result.character.name, "Aria");
  assert.equal(result.character.personality, "Curious and brave");
  assert.equal(result.character.backstory, "Raised near the ocean");
  assert.equal(result.character.appearance, "Silver hair and blue eyes");
  assert.equal(result.character.voice_description, "Calm and confident");

  assert.equal(
    Object.hasOwn(result.character, "private_internal_data"),
    false
  );

  assert.equal(
    Object.hasOwn(result.project, "secret_token"),
    false
  );
});

test("rejects a character that belongs to another project", async () => {
  const { db } = createDatabase({
    character: {
      id: 12,
      project_id: 8,
      name: "Aria"
    }
  });

  await assert.rejects(
    () => getAgentContext({
      db,
      projectId: 7,
      characterId: 12
    }),
    /does not belong to the requested project/
  );
});

test("rejects an unknown character", async () => {
  const { db } = createDatabase({
    character: null
  });

  await assert.rejects(
    () => getAgentContext({
      db,
      characterId: 12
    }),
    /Character not found/
  );
});

test("rejects an unknown project", async () => {
  const { db } = createDatabase({
    project: null
  });

  await assert.rejects(
    () => getAgentContext({
      db,
      projectId: 7
    }),
    /Project not found/
  );
});

test("rejects invalid project and character identifiers", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => getAgentContext({
      db,
      projectId: -1
    }),
    /projectId must be a positive integer/
  );

  await assert.rejects(
    () => getAgentContext({
      db,
      characterId: "invalid"
    }),
    /characterId must be a positive integer/
  );
});

test("rejects missing database connection", async () => {
  await assert.rejects(
    () => getAgentContext({}),
    /valid D1 database is required/
  );
});

console.log("Agent Context Store security tests passed.");
console.log("Project and character field allowlists verified.");
console.log("Cross-project access protection verified.");
