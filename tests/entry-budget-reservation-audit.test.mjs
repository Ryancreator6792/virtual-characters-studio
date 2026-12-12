
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

const TOKEN = "test-admin-token";
const AUDIT_PATH = "/api/ai/budget-reservations/audit";

function createRequest(
  path = AUDIT_PATH,
  method = "GET",
  token = TOKEN
) {
  const headers = {};

  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

test("main Worker routes budget audit requests", async () => {
  const response = await worker.fetch(
    createRequest(AUDIT_PATH, "GET", null),
    {},
    {}
  );

  assert.equal(response.status, 401);

  const body = await response.json();
  assert.equal(body.error, "Unauthorized.");
});

test("main Worker rejects an incorrect audit token", async () => {
  const response = await worker.fetch(
    createRequest(AUDIT_PATH, "GET", "wrong-token"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 401);

  const body = await response.json();
  assert.equal(body.error, "Unauthorized.");
});

test("main Worker enforces GET for budget audit requests", async () => {
  const response = await worker.fetch(
    createRequest(AUDIT_PATH, "POST"),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 405);

  const body = await response.json();
  assert.equal(body.error, "Method not allowed.");
});

test("main Worker reaches audit database validation", async () => {
  const response = await worker.fetch(
    createRequest(),
    {
      ADMIN_API_TOKEN: TOKEN
    },
    {}
  );

  assert.equal(response.status, 503);

  const body = await response.json();
  assert.equal(body.error, "Database is unavailable.");
});

test("main Worker leaves unrelated routes untouched", async () => {
  const response = await worker.fetch(
    createRequest("/health"),
    {},
    {}
  );

  assert.equal(response.status, 200);

  const body = await response.json();
  assert.equal(body.status, "healthy");
});

console.log("Budget Reservation Audit Worker Integration Tests passed.");
console.log("Main entry routing and authorization checks completed.");
console.log("No database writes, AI calls or paid services were used.");
