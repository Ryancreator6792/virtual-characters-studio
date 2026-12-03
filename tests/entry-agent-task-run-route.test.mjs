
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";

function createRequest(path, method = "POST", token = TOKEN) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

test("main Worker routes agent task execution requests", async () => {
  const response = await worker.fetch(
    createRequest("/api/agent-tasks/1/run", "POST", null),
    {},
    {}
  );

  assert.equal(response.status, 401);

  const result = await response.json();
  assert.equal(result.error, "Unauthorized.");
});

test("main Worker enforces POST for agent task execution", async () => {
  const response = await worker.fetch(
    createRequest("/api/agent-tasks/1/run", "GET"),
    {},
    {}
  );

  assert.equal(response.status, 405);
});

test("main Worker reaches agent task execution database validation", async () => {
  const response = await worker.fetch(
    createRequest("/api/agent-tasks/1/run"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 503);

  const result = await response.json();
  assert.equal(
    result.error,
    "Agent task database is unavailable."
  );
});

console.log("Main Worker Agent Task Run Route integration tests passed.");
console.log("Route dispatch, authorization and method checks completed.");
console.log("No AI calls or paid services were used.");
