import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerCompanionOverviewRoute } from "../src/companion/owner-companion-overview-route.js";

const OWNER = "owner@example.com";
const PATH = "/api/companion/owner/manual-resume-dispatch-inspections/73";
function request(path = PATH, method = "GET") { return new Request("https://vcs.example.workers.dev" + path, { method }); }
function access(email = OWNER) { return { async getIdentity() { return { email }; } }; }
function database() { return { prepare() { return { bind() { return { async all() { return { results: [] }; } }; } }; } }; }

test("dispatch inspection route is GET-only and validates canonical task IDs", async () => {
  const method = await handleOwnerCompanionOverviewRoute(request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER, DB: database() }, access());
  assert.equal(method.status, 405);
  for (const path of ["/api/companion/owner/manual-resume-dispatch-inspections/0",
    "/api/companion/owner/manual-resume-dispatch-inspections/073",
    "/api/companion/owner/manual-resume-dispatch-inspections/nope"]) {
    const response = await handleOwnerCompanionOverviewRoute(request(path), { OWNER_ACCESS_EMAIL: OWNER, DB: database() }, access());
    assert.equal(response.status, 400);
  }
});

test("dispatch inspection requires verified owner identity", async () => {
  const missing = await handleOwnerCompanionOverviewRoute(request(), { OWNER_ACCESS_EMAIL: OWNER, DB: database() }, undefined);
  assert.equal(missing.status, 401);
  const other = await handleOwnerCompanionOverviewRoute(request(), { OWNER_ACCESS_EMAIL: OWNER, DB: database() }, access("other@example.com"));
  assert.equal(other.status, 403);
});

test("dispatch inspection returns an independently scoped read-only report", async () => {
  const response = await handleOwnerCompanionOverviewRoute(request(), {
    OWNER_ACCESS_EMAIL: OWNER, DB: database()
  }, access());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.inspection.taskId, 73);
  assert.equal(body.inspection.returnedItems, 0);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.queuePublication, false);
  assert.equal(body.safety.taskExecution, false);
  assert.equal(body.safety.providerInvocation, false);
});
