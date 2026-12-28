import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerManualResumePreflightRoute } from "../src/companion/owner-manual-resume-preflight-route.js";
import { AGENT_REGISTRY_VERSION, getAgent } from "../src/agents/agent-registry.js";
import { DURABLE_TASK_RESUME_POLICY_VERSION } from "../src/agents/agent-task-resume-policy-registry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/manual-resume-preflights/9";
const NOW = "2026-12-27T10:00:00.000Z";
const PRIOR = "2026-12-27T09:59:00.000Z";

function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function eligibleInspection() {
  const agent = getAgent("system_observer");
  return {
    taskId: 9,
    observedAt: NOW,
    safeToResume: false,
    executionInvoked: false,
    task: {
      agentRole: "system_observer",
      taskType: "system_health_check",
      status: "failed",
      recoveryState: "awaiting_reconciliation",
      leaseGeneration: 2,
      recoveryTransitionId: null,
      attempts: 1,
      updatedAt: PRIOR,
      lease: { hasToken: false, active: false, expiresAt: null },
      checkpoint: { present: false, valid: true, stageKey: null, stageVersion: null, digest: null }
    },
    executionPolicy: {
      registryVersion: AGENT_REGISTRY_VERSION,
      resumePolicyVersion: DURABLE_TASK_RESUME_POLICY_VERSION,
      agentEnabled: true,
      agentMaxRetries: agent.maxRetries,
      maxAttempts: agent.maxRetries + 1,
      durableExecutorAllowed: true,
      restartSafeWithoutCheckpoint: true,
      checkpointResumeEnabled: false
    },
    evidence: {
      verified: true,
      effectCount: 1,
      issues: [],
      effects: [{
        effectId: 3,
        state: "not_applied",
        operationType: "observer.read",
        attemptGeneration: 1,
        lastLeaseGeneration: 1,
        createdAt: PRIOR,
        updatedAt: PRIOR,
        resolvedAt: PRIOR
      }]
    },
    reconciliationLease: { present: false, active: false, actorId: null, generation: null, expiresAt: null },
    approvals: { pendingCount: 0, records: [] },
    commits: { count: 0, outcomes: [] }
  };
}
function env() {
  return {
    OWNER_ACCESS_EMAIL: OWNER_EMAIL,
    DB: { prepare() { throw new Error("The route must not write or query when inspection is injected."); } }
  };
}

test("ignores unrelated paths", async () => {
  assert.equal(await handleOwnerManualResumePreflightRoute(
    request("/health"), {}, access()
  ), null);
});

test("requires GET and validates canonical positive task IDs", async () => {
  const method = await handleOwnerManualResumePreflightRoute(
    request(PATH, "POST"), env(), access()
  );
  assert.equal(method.status, 405);
  for (const path of [
    "/api/companion/owner/manual-resume-preflights/0",
    "/api/companion/owner/manual-resume-preflights/09",
    "/api/companion/owner/manual-resume-preflights/1x",
    "/api/companion/owner/manual-resume-preflights/99999999999999999"
  ]) {
    const response = await handleOwnerManualResumePreflightRoute(request(path), env(), access());
    assert.equal(response.status, 400);
  }
});

test("requires the verified Cloudflare Access owner identity", async () => {
  const missing = await handleOwnerManualResumePreflightRoute(request(), env(), undefined);
  assert.equal(missing.status, 401);
  const other = await handleOwnerManualResumePreflightRoute(request(), env(), access("other@example.com"));
  assert.equal(other.status, 403);
});

test("returns a bounded read-only policy candidate without granting resume authority", async () => {
  let inspected = false;
  let evaluated = false;
  const inspection = eligibleInspection();
  const response = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async ({ taskId }) => {
      inspected = true;
      assert.equal(taskId, 9);
      return inspection;
    },
    evaluateEligibility: ({ inspection: received, now }) => {
      evaluated = true;
      assert.equal(received, inspection);
      assert.equal(now, NOW);
      return {
        policyEligible: true,
        reason: "all_read_only_eligibility_gates_passed",
        taskId: 9,
        taskType: "system_health_check",
        agentRole: "system_observer",
        attempts: 1,
        maxAttempts: 2,
        effectCount: 1,
        executionInvoked: false,
        atomicCommitRequired: true
      };
    },
    now: () => NOW
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(inspected, true);
  assert.equal(evaluated, true);
  assert.equal(body.preflight.policyEligible, true);
  assert.equal(body.preflight.snapshotFingerprint.version, "v1");
  assert.match(body.preflight.snapshotFingerprint.sha256, /^[0-9a-f]{64}$/);
  assert.equal(body.preflight.checkpoint.present, false);
  assert.equal(body.preflight.checkpoint.valid, true);
  assert.equal(body.preflight.policyProvenance.resumePolicyVersion, DURABLE_TASK_RESUME_POLICY_VERSION);
  assert.equal(body.preflight.resumeAuthorized, false);
  assert.equal(body.preflight.authorizationRequired, true);
  assert.equal(body.preflight.atomicCommitRequired, true);
  assert.equal(body.preflight.executionInvoked, false);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.databaseWrites, false);
  assert.equal(body.safety.authorizationIssued, false);
  assert.equal(body.safety.authorizationConsumed, false);
  assert.equal(body.safety.taskMutation, false);
  assert.equal(body.safety.dispatchIntentCreated, false);
  assert.equal(body.safety.queuePublished, false);
  assert.equal(body.safety.taskExecution, false);
  assert.equal(body.safety.providerInvocation, false);
  assert.equal(JSON.stringify(body).includes("effectId"), false);
  assert.equal(JSON.stringify(body).includes("operationType"), false);
});

test("the real deny-by-default evaluator is used for an eligible inspected snapshot", async () => {
  const response = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => eligibleInspection(),
    now: () => NOW
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.preflight.policyEligible, true);
  assert.equal(body.preflight.reason, "all_read_only_eligibility_gates_passed");
  assert.equal(body.preflight.taskType, "system_health_check");
  assert.equal(body.preflight.agentRole, "system_observer");
  assert.equal(body.preflight.resumeAuthorized, false);
  assert.equal(body.preflight.executionInvoked, false);
  assert.equal(body.safety.databaseWrites, false);
});

test("a denied policy remains a read-only denial with its bounded reason", async () => {
  const response = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => eligibleInspection(),
    evaluateEligibility: async () => ({
      policyEligible: false,
      reason: "effect_state_not_resume_eligible",
      executionInvoked: false
    }),
    now: () => NOW
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.preflight.policyEligible, false);
  assert.equal(body.preflight.reason, "effect_state_not_resume_eligible");
  assert.equal(body.preflight.resumeAuthorized, false);
  assert.equal(body.safety.taskMutation, false);
});

test("fails closed for unavailable storage, inspection, identity, or malformed policy results", async () => {
  const unavailable = await handleOwnerManualResumePreflightRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: {} }, access()
  );
  assert.equal(unavailable.status, 503);

  const failedInspection = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => { throw new Error("unavailable"); }
  });
  assert.equal(failedInspection.status, 503);

  const wrongTask = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => ({ taskId: 8 })
  });
  assert.equal(wrongTask.status, 503);

  const malformedDecision = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => eligibleInspection(),
    evaluateEligibility: async () => ({ policyEligible: true, reason: "unsafe", executionInvoked: true })
  });
  assert.equal(malformedDecision.status, 503);
});


test("fails closed when the inspection fingerprint is malformed or unavailable", async () => {
  const malformed = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => eligibleInspection(),
    createFingerprint: async () => ({ version: "v1", sha256: "not-a-digest" }),
    now: () => NOW
  });
  assert.equal(malformed.status, 503);

  const unavailable = await handleOwnerManualResumePreflightRoute(request(), env(), access(), {
    inspectRecovery: async () => eligibleInspection(),
    createFingerprint: async () => { throw new Error("digest unavailable"); },
    now: () => NOW
  });
  assert.equal(unavailable.status, 503);
});
