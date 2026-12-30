import test from "node:test";
import assert from "node:assert/strict";
import {
  NONPROD,
  runNonprodExpiredLeaseRecoverySmoke
} from "../scripts/run-agent-queue-nonprod-expired-lease-recovery-smoke.mjs";

test("recovery smoke is pinned to the isolated Nonprod D1 and Queue", () => {
  assert.equal(NONPROD.databaseName, "vcs-agent-queue-nonprod");
  assert.equal(NONPROD.databaseId, "436b1bbd-a360-40f4-9777-eb7c550e0c61");
  assert.equal(NONPROD.queueName, "vcs-agent-task-dispatch-nonprod");
  assert.equal(NONPROD.consumerWorker, "vcs-agent-queue-consumer-nonprod");
  assert.equal(NONPROD.dlqName, "vcs-agent-task-dispatch-nonprod-dlq");
});

test("recovery smoke rejects missing token, confirmation, or run identity before network access", async () => {
  let fetchCalls = 0;
  const fetchImpl = async () => { fetchCalls += 1; throw new Error("unexpected network call"); };
  await assert.rejects(runNonprodExpiredLeaseRecoverySmoke({
    token: "", confirmation: "RUN_NONPROD_EXPIRED_LEASE_RECOVERY_SMOKE",
    runId: "123", fetchImpl
  }), /TOKEN is required/);
  await assert.rejects(runNonprodExpiredLeaseRecoverySmoke({
    token: "test-token", confirmation: "wrong", runId: "123", fetchImpl
  }), /confirmation is missing/);
  await assert.rejects(runNonprodExpiredLeaseRecoverySmoke({
    token: "test-token", confirmation: "RUN_NONPROD_EXPIRED_LEASE_RECOVERY_SMOKE",
    runId: "../main", fetchImpl
  }), /GitHub Actions run ID/);
  assert.equal(fetchCalls, 0);
});

test("recovery smoke never retries a Queue publish or mutates the DLQ", () => {
  const source = String(runNonprodExpiredLeaseRecoverySmoke);
  assert.match(source, /queueMessagesPublished: 1/);
  assert.match(source, /originalDlqMessagesModified: false/);
  assert.match(source, /candidateTaskExecuted: false/);
});
