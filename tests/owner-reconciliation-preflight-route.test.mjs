import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerReconciliationPreflightRoute as handle } from "../src/companion/owner-reconciliation-preflight-route.js";

const path = "https://vcs.example/api/companion/owner/reconciliation/preflight";
const access = { async getIdentity() { return { email: "owner@example.com" }; } };
const attackerAccess = { async getIdentity() { return { email: "attacker@example.com" }; } };
const validBody = { taskId: 42, effectId: 7, approvalId: "approval-42", resolution: "applied" };

function createEnv() {
  return {
    OWNER_ACCESS_EMAIL: "owner@example.com",
    DB: {
      calls: [],
      prepare(sql) {
        this.calls.push(sql.trim().replace(/\\s+/g, " "));
        return {
          bind() {
            return {
              async first() { return null; },
              async all() { return { results: [] }; }
            };
          }
        };
      },
      async batch() {
        throw new Error("preflight route must not batch writes");
      }
    }
  };
}

function request(body = validBody, overrides = {}) {
  const headers = new Headers({
    Origin: "https://vcs.example",
    "Content-Type": "application/json"
  });
  for (const [key, value] of Object.entries(overrides.headers || {})) {
    headers.set(key, value);
  }
  const method = overrides.method || "POST";
  return new Request(path, {
    method,
    headers,
    body: method === "GET" ? undefined : (overrides.rawBody ?? JSON.stringify(body))
  });
}

function streamingRequest(stream, headers = {}) {
  return new Request(path, {
    method: "POST",
    headers: new Headers({
      Origin: "https://vcs.example",
      "Content-Type": "application/json",
      ...headers
    }),
    body: stream,
    duplex: "half"
  });
}

test("route ignores unrelated paths", async () => {
  assert.equal(await handle(new Request("https://vcs.example/health"), createEnv(), access), null);
});

test("route requires POST and returns no-store headers", async () => {
  const response = await handle(request(undefined, { method: "GET" }), createEnv(), access);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("route denies unauthenticated callers before reading body or querying database", async () => {
  const env = createEnv();
  const response = await handle(request(undefined, { rawBody: "not-json" }), env, attackerAccess);
  assert.equal(response.status, 403);
  assert.equal(env.DB.calls.length, 0);
});

test("route rejects cross-origin requests before querying database", async () => {
  const env = createEnv();
  const response = await handle(request(validBody, { headers: { Origin: "https://attacker.example" } }), env, access);
  assert.equal(response.status, 403);
  assert.equal(env.DB.calls.length, 0);
});

test("route requires JSON content type before reading or querying database", async () => {
  const env = createEnv();
  const response = await handle(request(validBody, { headers: { "Content-Type": "text/plain" } }), env, access);
  assert.equal(response.status, 415);
  assert.equal(env.DB.calls.length, 0);
});

test("route cancels an oversized streamed body as soon as the byte limit is crossed", async () => {
  const env = createEnv();
  let cancelled = false;
  let pulled = 0;
  const stream = new ReadableStream({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new Uint8Array(1025));
    },
    cancel() {
      cancelled = true;
    }
  });
  const response = await handle(streamingRequest(stream), env, access);
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
  assert.equal(pulled, 1);
  assert.equal(env.DB.calls.length, 0);
});

test("route accepts a valid JSON body split across stream chunks", async () => {
  const env = createEnv();
  const encoded = new TextEncoder().encode(JSON.stringify(validBody));
  const split = Math.floor(encoded.byteLength / 2);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoded.slice(0, split));
      controller.enqueue(encoded.slice(split));
      controller.close();
    }
  });
  const response = await handle(streamingRequest(stream), env, access);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.safety.readOnly, true);
  assert.equal(env.DB.calls.length > 0, true);
  assert.equal(env.DB.calls.every(sql => sql.startsWith("SELECT")), true);
});

test("route rejects malformed JSON and caller-supplied identity or evidence fields", async () => {
  const env = createEnv();
  const malformed = await handle(request(undefined, { rawBody: "{" }), env, access);
  assert.equal(malformed.status, 400);
  const forged = await handle(request({ ...validBody, ownerId: "owner", evidenceDigest: "forged" }), env, access);
  assert.equal(forged.status, 400);
  assert.equal(env.DB.calls.length, 0);
});

test("route rejects invalid IDs and unsupported resolutions", async () => {
  const env = createEnv();
  const badId = await handle(request({ ...validBody, taskId: 0 }), env, access);
  const badResolution = await handle(request({ ...validBody, resolution: "retry" }), env, access);
  assert.equal(badId.status, 400);
  assert.equal(badResolution.status, 400);
  assert.equal(env.DB.calls.length, 0);
});

test("authorized route returns fail-closed read-only preflight and never writes", async () => {
  const env = createEnv();
  const response = await handle(request(), env, access);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.preflight.ready, false);
  assert.equal(data.preflight.commitAllowed, false);
  assert.equal(data.safety.readOnly, true);
  assert.equal(data.safety.approvalConsumed, false);
  assert.equal(data.safety.providerInvoked, false);
  assert.equal(env.DB.calls.length > 0, true);
  assert.equal(env.DB.calls.every(sql => sql.startsWith("SELECT")), true);
});
