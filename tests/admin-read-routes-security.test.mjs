import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import {
  handleCharacterIdentityReferenceRoute
} from "../src/characters/character-identity-reference-route.js";

const TOKEN = "test-admin-token";

const CHARACTER = {
  id: 1,
  name: "Ragnar",
  character_type: "AI storyteller",
  description: "An original fantasy storyteller.",
  personality: "Bold and curious.",
  backstory: "An explorer from a fictional world.",
  appearance: "Distinctive fantasy clothing.",
  voice_description: "Deep cinematic narrator voice.",
  language: "English",
  target_audience: "Fantasy fans."
};

function makeEnv({ token = TOKEN } = {}) {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    ADMIN_API_TOKEN: token,
    DB: {
      prepare(sql) {
        databaseCalls += 1;

        return {
          bind() {
            return this;
          },
          async first() {
            if (sql.includes("COUNT(*)")) {
              return { total: 1 };
            }
            return CHARACTER;
          },
          async all() {
            return { results: [CHARACTER] };
          }
        };
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        return { response: "test" };
      }
    }
  };

  return {
    env,
    getDatabaseCalls: () => databaseCalls,
    getAiCalls: () => aiCalls
  };
}

function request(path, { method = "GET", token = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

test("admin character and database read routes reject unauthenticated requests", async () => {
  const paths = [
    "/api/db-check",
    "/api/characters",
    "/api/characters/1"
  ];

  for (const path of paths) {
    const state = makeEnv();
    const response = await worker.fetch(request(path), state.env, {});

    assert.equal(response.status, 401, path);
    assert.equal(state.getDatabaseCalls(), 0, path);
  }
});

test("AI diagnostic routes reject unauthenticated requests without invoking AI", async () => {
  const paths = [
    "/api/ai/mock-test",
    "/api/ai/failure-test",
    "/api/ai/cloudflare-test"
  ];

  for (const path of paths) {
    const state = makeEnv();
    const response = await worker.fetch(
      request(path, { method: "POST" }),
      state.env,
      {}
    );

    assert.equal(response.status, 401, path);
    assert.equal(state.getAiCalls(), 0, path);
  }
});

test("AI diagnostic routes require POST", async () => {
  const paths = [
    "/api/ai/mock-test",
    "/api/ai/failure-test",
    "/api/ai/cloudflare-test"
  ];

  for (const path of paths) {
    const state = makeEnv();
    const response = await worker.fetch(
      request(path, { method: "GET", token: TOKEN }),
      state.env,
      {}
    );

    assert.equal(response.status, 405, path);
    assert.equal(state.getAiCalls(), 0, path);
  }
});

test("admin read routes remain available with a valid token", async () => {
  for (const path of [
    "/api/db-check",
    "/api/characters",
    "/api/characters/1"
  ]) {
    const state = makeEnv();
    const response = await worker.fetch(
      request(path, { token: TOKEN }),
      state.env,
      {}
    );

    assert.equal(response.status, 200, path);
    assert.equal(state.getDatabaseCalls(), 1, path);
  }
});

test("admin read routes fail closed when the admin token is not configured", async () => {
  const state = makeEnv({ token: undefined });

  const response = await worker.fetch(
    request("/api/characters"),
    state.env,
    {}
  );

  assert.equal(response.status, 503);
  assert.equal(state.getDatabaseCalls(), 0);
});

test("identity reference route rejects unauthenticated requests before database access", async () => {
  const state = makeEnv();

  const response = await handleCharacterIdentityReferenceRoute(
    request("/api/characters/1/identity-reference"),
    state.env
  );

  assert.equal(response.status, 401);
  assert.equal(state.getDatabaseCalls(), 0);
});

test("identity reference route returns stored identity to an authorized admin", async () => {
  const state = makeEnv();

  const response = await handleCharacterIdentityReferenceRoute(
    request("/api/characters/1/identity-reference", { token: TOKEN }),
    state.env
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.identity_reference.identity.name, "Ragnar");
  assert.equal(state.getDatabaseCalls(), 1);
});

test("identity reference route fails closed when the admin token is missing", async () => {
  const state = makeEnv({ token: undefined });

  const response = await handleCharacterIdentityReferenceRoute(
    request("/api/characters/1/identity-reference"),
    state.env
  );

  assert.equal(response.status, 503);
  assert.equal(state.getDatabaseCalls(), 0);
});

console.log("Admin read-route security tests passed.");
