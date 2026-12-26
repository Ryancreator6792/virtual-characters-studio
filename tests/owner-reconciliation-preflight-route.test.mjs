import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerReconciliationPreflightRoute as handle } from "../src/companion/owner-reconciliation-preflight-route.js";

const path = "https://vcs.example/api/companion/owner/reconciliation/preflight";
const access = { async getIdentity() { return { email: "owner@example.com" }; } };
const env = { OWNER_ACCESS_EMAIL: "owner@example.com", DB: {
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
  async batch() { throw new Error("preflight route must not batch writes"); }
} };
const validBody = { taskId: 42, effectId: 7, approvalId: "approval-42", resolution: "applied" };

test("route ignores unrelated paths", async () => {
  assert.equal(await handle(new Request("https://vcs.example/health"), env, access), null);
});

test("route requires POST", async () => {
  const response = await handle(new Request(path), env, access);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("route denies unauthenticated callers before reading body or database", async () => {
  const response = await handle(new Request(path, { method: "POST", body: "not-json" }), env,
    { async getIdentity() { return { email: "attacker@example.com" }; } });
  assert.equal(response.status, 403);
  assert.equal(env.DB.calls.length, 0);
});

test("route rejects caller-supplied identity and action fingerprint fields", async () => {
  const response = await handle(new Request(path, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...validBody, ownerId: "owner", evidenceDigest: "forged" })
  }), env, access);
  assert.equal(response.status, 400);
  assert.equal(env.DB.calls.length, 0);
});

test("authorized route returns fail-closed read-only preflight and never writes", async () => {
  env.DB.calls.length = 0;
  const response = await handle(new Request(path, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(validBody)
  }), env, access);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.preflight.ready, false);
  assert.equal(data.preflight.commitAllowed, false);
  assert.equal(data.safety.readOnly, true);
  assert.equal(data.safety.approvalConsumed, false);
  assert.equal(data.safety.providerInvoked, false);
  assert.equal(env.DB.calls.every(sql => sql.startsWith("SELECT")), true);
});
