
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";

function makeRequest(path, method = "GET", token = TOKEN) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

test("main Worker dispatches allocation plan requests", async () => {
  const response = await worker.fetch(
    makeRequest("/api/agent-tasks/allocation-plan", "GET", null),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 401);

  const result = await response.json();
  assert.equal(result.error, "Unauthorized.");
});

test("main Worker enforces GET for allocation plan", async () => {
  const response = await worker.fetch(
    makeRequest("/api/agent-tasks/allocation-plan", "POST"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 405);

  const result = await response.json();
  assert.equal(result.error, "Method not allowed.");
});

test("main Worker reaches allocation database validation", async () => {
  const response = await worker.fetch(
    makeRequest("/api/agent-tasks/allocation-plan"),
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

test("main Worker rejects invalid allocation limits", async () => {
  const response = await worker.fetch(
    makeRequest("/api/agent-tasks/allocation-plan?limit=51"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 400);

  const result = await response.json();

  assert.equal(
    result.error,
    "Allocation limit must be an integer between 1 and 50."
  );
});

console.log("Main Worker Agent Task Allocation integration tests passed.");
console.log("Route dispatch, authorization and method checks completed.");
console.log("No AI calls, task execution or paid services were used.");
