import test from "node:test";
import assert from "node:assert/strict";

import {
  handleOwnerCompanionOverviewRoute
} from "../src/companion/owner-companion-overview-route.js";

const OWNER_EMAIL = "owner@example.com";

function makeRequest(path, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}

function makeAccess(email = OWNER_EMAIL) {
  return {
    async getIdentity() {
      return { email };
    }
  };
}

test("overview route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionOverviewRoute(
      makeRequest("/health"),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
      makeAccess()
    ),
    null
  );
});

test("overview route requires GET", async () => {
  const response = await handleOwnerCompanionOverviewRoute(
    makeRequest("/api/companion/owner/overview", "POST"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );

  assert.equal(response.status, 405);
});

test("overview route rejects requests without Cloudflare Access identity", async () => {
  const response = await handleOwnerCompanionOverviewRoute(
    makeRequest("/api/companion/owner/overview"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    undefined
  );

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Unauthorized." });
});

test("overview route rejects a non-owner Access identity", async () => {
  const response = await handleOwnerCompanionOverviewRoute(
    makeRequest("/api/companion/owner/overview"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess("another-user@example.com")
  );

  assert.equal(response.status, 403);
});

test("overview route fails closed when the operations database is unavailable", async () => {
  const response = await handleOwnerCompanionOverviewRoute(
    makeRequest("/api/companion/owner/overview"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "Operations database is unavailable."
  });
});


test("overview exposes reconciliation as an independently statused read-only section", async () => {
  const response = await handleOwnerCompanionOverviewRoute(
    makeRequest("/api/companion/owner/overview"),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: {
        prepare() {
          throw new Error("synthetic database unavailability");
        }
      }
    },
    makeAccess()
  );
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.sections.reconciliation.status, "unavailable");
  assert.equal(data.sections.reconciliation.data, null);
  assert.equal(data.sections.recoveryCandidates.status, "unavailable");
  assert.equal(data.sections.recoveryCandidates.data, null);
  assert.equal(data.safety.readOnly, true);
  assert.equal(data.safety.reconciliationMutation, false);
  assert.equal(data.safety.recoveryExecution, false);
});


test("overview exposes manual-resume dispatch as an independently statused read-only section", async () => {
  const response = await handleOwnerCompanionOverviewRoute(
    makeRequest("/api/companion/owner/overview"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: { prepare() { throw new Error("synthetic database unavailability"); } } },
    makeAccess()
  );
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.sections.manualResumeDispatch.status, "unavailable");
  assert.equal(data.sections.manualResumeDispatch.data, null);
  assert.equal(data.safety.readOnly, true);
  assert.equal(data.safety.outboxDispatch, false);
});
