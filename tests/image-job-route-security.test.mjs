
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleImageJobRoutes
} from "../src/ai/image-job-route.js";

const TOKEN = "test-admin-token";
const URL = "https://example.com/api/image-jobs";

function makeRequest({
  body = "",
  contentType = "application/json",
  includeContentType = true,
  path = "/api/image-jobs"
} = {}) {
  const headers = {
    Authorization: `Bearer ${TOKEN}`
  };

  if (includeContentType) {
    headers["Content-Type"] = contentType;
  }

  return new Request(`https://example.com${path}`, {
    method: "POST",
    headers,
    body
  });
}

function makeEnv() {
  return {
    ADMIN_API_TOKEN: TOKEN,
    DB: {
      prepare() {
        throw new Error("Database should not be accessed by validation tests.");
      }
    }
  };
}

test("rejects POST requests without Content-Type", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({
      includeContentType: false,
      body: JSON.stringify({ characterId: 1 })
    }),
    makeEnv()
  );

  assert.equal(response.status, 415);
});

test("rejects unsupported Content-Type", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({
      contentType: "text/plain",
      body: JSON.stringify({ characterId: 1 })
    }),
    makeEnv()
  );

  assert.equal(response.status, 415);
});

test("rejects an empty JSON body", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({ body: "   " }),
    makeEnv()
  );

  assert.equal(response.status, 400);
});

test("rejects a JSON array instead of an object", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({ body: JSON.stringify([1, 2, 3]) }),
    makeEnv()
  );

  assert.equal(response.status, 400);
});

test("rejects a JSON string instead of an object", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({ body: JSON.stringify("hello") }),
    makeEnv()
  );

  assert.equal(response.status, 400);
});

test("rejects malformed JSON", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({ body: "{invalid-json" }),
    makeEnv()
  );

  assert.equal(response.status, 400);
});

test("rejects request bodies larger than 16 KB", async () => {
  const largeBody = JSON.stringify({
    characterId: 1,
    metadata: "x".repeat(17 * 1024)
  });

  const response = await handleImageJobRoutes(
    makeRequest({ body: largeBody }),
    makeEnv()
  );

  assert.equal(response.status, 413);
});

test("rejects URLs longer than 2048 characters", async () => {
  const longPath = `/api/image-jobs?data=${"x".repeat(2100)}`;

  const response = await handleImageJobRoutes(
    new Request(`https://example.com${longPath}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${TOKEN}`
      }
    }),
    makeEnv()
  );

  assert.equal(response.status, 414);
});

test("returns security headers on validation errors", async () => {
  const response = await handleImageJobRoutes(
    makeRequest({
      body: "",
    }),
    makeEnv()
  );

  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );

  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
});
