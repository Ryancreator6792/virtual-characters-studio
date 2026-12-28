import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { handleOwnerReconciliationCommitRoute as handle } from "../src/companion/owner-reconciliation-commit-route.js";

const url = "https://vcs.example/api/companion/owner/reconciliation/commit";
const access = { async getIdentity() { return { email: "owner@example.com" }; } };
const attacker = { async getIdentity() { return { email: "attacker@example.com" }; } };
const validBody = { taskId: 42, effectId: 7, approvalId: "approval-42", resolution: "applied" };

function env() {
  return {
    OWNER_ACCESS_EMAIL: "owner@example.com",
    DB: {
      calls: [],
      prepare(sql) {
        this.calls.push(sql.trim().replace(/\s+/g, " "));
        return { bind() { return { async first() { return null; }, async all() { return { results: [] }; } }; } };
      },
      async batch() { throw new Error("No write expected in this fixture."); }
    }
  };
}
function request(body = validBody, options = {}) {
  const headers = new Headers({
    Origin: "https://vcs.example",
    "Content-Type": "application/json"
  });
  for (const [key, value] of Object.entries(options.headers || {})) headers.set(key, value);
  const method = options.method || "POST";
  return new Request(url, {
    method,
    headers,
    body: method === "GET" ? undefined : (options.rawBody ?? JSON.stringify(body))
  });
}

test("route ignores unrelated paths", async () => {
  assert.equal(await handle(new Request("https://vcs.example/health"), env(), access), null);
});

test("route rejects non-owner before touching request body or storage", async () => {
  const e = env();
  const response = await handle(request(undefined, { rawBody: "not-json" }), e, attacker);
  assert.equal(response.status, 403);
  assert.equal(e.DB.calls.length, 0);
});

test("route requires POST and same-origin JSON requests", async () => {
  const e = env();
  assert.equal((await handle(request(undefined, { method: "GET" }), e, access)).status, 405);
  assert.equal((await handle(request(validBody, { headers: { Origin: "https://attacker.example" } }), e, access)).status, 403);
  assert.equal((await handle(request(validBody, { headers: { "Content-Type": "text/plain" } }), e, access)).status, 415);
  assert.equal(e.DB.calls.length, 0);
});

test("route rejects malformed, oversized, extra, and invalid input before database access", async () => {
  const e = env();
  assert.equal((await handle(request(undefined, { rawBody: "{" }), e, access)).status, 400);
  assert.equal((await handle(request(undefined, { rawBody: " ".repeat(1025) }), e, access)).status, 413);
  assert.equal((await handle(request({ ...validBody, ownerId: "owner" }), e, access)).status, 400);
  assert.equal((await handle(request({ ...validBody, resolution: "retry" }), e, access)).status, 400);
  assert.equal((await handle(request({ ...validBody, approvalId: "   " }), e, access)).status, 400);
  assert.equal((await handle(request({ ...validBody, approvalId: "a".repeat(129) }), e, access)).status, 400);
  assert.equal(e.DB.calls.length, 0);
});

test("oversized streaming bodies are cancelled as soon as the byte limit is crossed", async () => {
  const e = env();
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1024));
      controller.enqueue(new Uint8Array(1));
    },
    cancel() {
      cancelled = true;
    }
  });
  const streamedRequest = new Request(url, {
    method: "POST",
    headers: {
      Origin: "https://vcs.example",
      "Content-Type": "application/json"
    },
    body,
    duplex: "half"
  });
  const response = await handle(streamedRequest, e, access);
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
  assert.equal(e.DB.calls.length, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
});

test("body limit is measured in UTF-8 bytes rather than JavaScript characters", async () => {
  const e = env();
  const multibyte = "é".repeat(513);
  const response = await handle(request(undefined, { rawBody: multibyte }), e, access);
  assert.equal(response.status, 413);
  assert.equal(e.DB.calls.length, 0);
});

test("authorized request delegates to coordinator and fails closed on unavailable evidence", async () => {
  const e = env();
  const response = await handle(request(), e, access);
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.success, undefined);
  assert.equal(body.safety.taskResumed, false);
  assert.equal(body.safety.retryScheduled, false);
  assert.equal(body.safety.queuePublished, false);
  assert.equal(body.safety.providerInvoked, false);
  assert.equal(e.DB.calls.length > 0, true);
  assert.equal(e.DB.calls.every(sql => sql.startsWith("SELECT")), true);
  assert.equal(JSON.stringify(body).includes("owner@example.com"), false);
});

test("route exposes only the coordinator and trusted identity dependencies", async () => {
  const source = await readFile(new URL("../src/companion/owner-reconciliation-commit-route.js", import.meta.url), "utf8");
  const imports = [...source.matchAll(/^\s*import\s+.*?\s+from\s+["']([^"']+)["'];?\s*$/gm)]
    .map(match => match[1]).sort();
  assert.deepEqual(imports, [
    "../agents/owner-reconciliation-commit-coordinator.js",
    "./owner-access-identity.js"
  ]);
  assert.doesNotMatch(source, /\b(?:fetch|setTimeout|setInterval)\s*\(/);
});


test("route fails closed when the trusted Access identity lookup throws", async () => {
  const e = env();
  const unavailableAccess = { async getIdentity() { throw new Error("identity provider unavailable"); } };
  const response = await handle(request(undefined, { rawBody: "not-json" }), e, unavailableAccess);
  assert.equal(response.status, 401);
  assert.equal(e.DB.calls.length, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("route fails closed when the trusted Access identity is absent or malformed", async () => {
  const e = env();
  const missing = await handle(request(), e, { async getIdentity() { return null; } });
  const malformed = await handle(request(), e, { async getIdentity() { return { email: "not-an-email" }; } });
  assert.equal(missing.status, 401);
  assert.equal(malformed.status, 401);
  assert.equal(e.DB.calls.length, 0);
});

test("route fails closed on a throwing identity email accessor", async () => {
  const e = env();
  const identity = {};
  Object.defineProperty(identity, "email", { get() { throw new Error("invalid identity object"); } });
  const response = await handle(request(), e, { async getIdentity() { return identity; } });
  assert.equal(response.status, 401);
  assert.equal(e.DB.calls.length, 0);
});

test("route rejects missing owner configuration before resolving Access identity or touching storage", async () => {
  const e = env();
  delete e.OWNER_ACCESS_EMAIL;
  let identityLookups = 0;
  const response = await handle(request(undefined, { rawBody: "not-json" }), e, {
    async getIdentity() { identityLookups += 1; return { email: "owner@example.com" }; }
  });
  assert.equal(response.status, 503);
  assert.equal(identityLookups, 0);
  assert.equal(e.DB.calls.length, 0);
});

test("caller-controlled identity headers and query parameters cannot override the Access principal", async () => {
  const e = env();
  const forgedRequest = new Request(url + "?email=owner%40example.com", {
    method: "POST",
    headers: {
      Origin: "https://vcs.example",
      "Content-Type": "application/json",
      "Cf-Access-Authenticated-User-Email": "owner@example.com",
      Cookie: "email=owner@example.com"
    },
    body: JSON.stringify(validBody)
  });
  const response = await handle(forgedRequest, e, attacker);
  assert.equal(response.status, 403);
  assert.equal(e.DB.calls.length, 0);
});


test("route fails closed when the trusted Access getIdentity accessor throws", async () => {
  const e = env();
  const unavailableAccess = {};
  Object.defineProperty(unavailableAccess, "getIdentity", {
    get() { throw new Error("unreadable Access context"); }
  });
  const response = await handle(request(undefined, { rawBody: "not-json" }), e, unavailableAccess);
  assert.equal(response.status, 401);
  assert.equal(e.DB.calls.length, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("trusted Access identity method retains its execution-context receiver", async () => {
  const e = env();
  const accessContext = {
    authenticated: true,
    async getIdentity() {
      assert.equal(this, accessContext);
      return { email: "owner@example.com" };
    }
  };
  const response = await handle(request(), e, accessContext);
  assert.equal(response.status, 409);
  assert.equal(e.DB.calls.length > 0, true);
});
