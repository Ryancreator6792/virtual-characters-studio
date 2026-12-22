import test from "node:test";
import assert from "node:assert/strict";

import {
  handleR2StorageDiagnosticRoute
} from "../src/ai/r2-storage-diagnostic-route.js";

const adminToken = "test-admin-token";

function makeRequest(
  path = "/api/admin/r2-diagnostic",
  method = "POST",
  token = adminToken
) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return new Request(`https://example.com${path}`, {
    method,
    headers
  });
}

function createStorage(overrides = {}) {
  const objects = new Map();

  return {
    objects,

    async put(key, value, options) {
      objects.set(key, {
        value: new TextDecoder().decode(value),
        options
      });
    },

    async get(key) {
      const stored = objects.get(key);

      if (!stored) return null;

      return {
        async text() {
          return stored.value;
        }
      };
    },

    async delete(key) {
      objects.delete(key);
    },

    ...overrides
  };
}

function createEnv(storage, overrides = {}) {
  return {
    ADMIN_API_TOKEN: adminToken,
    IMAGE_STORAGE: storage,
    ...overrides
  };
}

test("serves a no-store diagnostic page without exposing storage data", async () => {
  const response = await handleR2StorageDiagnosticRoute(
    makeRequest("/r2-storage-test", "GET"),
    createEnv(createStorage())
  );

  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(body, /Run R2 storage test/);
  assert.match(body, /ADMIN_API_TOKEN/);
  assert.match(body, /api\/admin\/r2-diagnostic/);
});

test("returns null for unrelated routes", async () => {
  const response = await handleR2StorageDiagnosticRoute(
    makeRequest("/health"),
    createEnv(createStorage())
  );

  assert.equal(response, null);
});

test("rejects requests without admin authorization", async () => {
  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(
      "/api/admin/r2-diagnostic",
      "POST",
      null
    ),
    createEnv(createStorage())
  );

  assert.equal(response.status, 401);
});

test("rejects unsupported methods", async () => {
  const response = await handleR2StorageDiagnosticRoute(
    makeRequest("/api/admin/r2-diagnostic", "GET"),
    createEnv(createStorage())
  );

  assert.equal(response.status, 405);
});

test("reports unavailable storage without attempting operations", async () => {
  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(),
    createEnv(null)
  );

  const body = await response.json();

  assert.equal(response.status, 503);
  assert.equal(body.success, undefined);
});

test("writes, reads, verifies, and deletes a temporary R2 object", async () => {
  const storage = createStorage();

  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(),
    createEnv(storage)
  );

  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.diagnostic, "r2_write_read_delete");
  assert.equal(body.write, true);
  assert.equal(body.read, true);
  assert.equal(body.cleanup, true);
  assert.equal(storage.objects.size, 0);
});

test("reports a failed write and does not attempt cleanup", async () => {
  let deleteCalls = 0;
  const storage = createStorage({
    async put() {
      throw new Error("simulated write failure");
    },
    async delete() {
      deleteCalls += 1;
    }
  });

  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(),
    createEnv(storage)
  );

  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.success, false);
  assert.equal(body.write, false);
  assert.equal(body.read, false);
  assert.equal(body.cleanup, false);
  assert.equal(deleteCalls, 0);
});

test("cleans up the object when read verification fails", async () => {
  const storage = createStorage({
    async get() {
      return {
        async text() {
          return "unexpected content";
        }
      };
    }
  });

  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(),
    createEnv(storage)
  );

  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.success, false);
  assert.equal(body.write, true);
  assert.equal(body.read, false);
  assert.equal(body.cleanup, true);
  assert.equal(storage.objects.size, 0);
});

test("reports cleanup failure even when write and read succeed", async () => {
  const storage = createStorage({
    async delete() {
      throw new Error("simulated cleanup failure");
    }
  });

  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(),
    createEnv(storage)
  );

  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.success, false);
  assert.equal(body.write, true);
  assert.equal(body.read, true);
  assert.equal(body.cleanup, false);
});

test("requires put, get, and delete operations", async () => {
  const response = await handleR2StorageDiagnosticRoute(
    makeRequest(),
    createEnv({
      async put() {},
      async get() {}
    })
  );

  assert.equal(response.status, 503);
});

console.log("R2 storage diagnostic route tests passed.");
