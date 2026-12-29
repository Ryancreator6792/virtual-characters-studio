import test from "node:test";
import assert from "node:assert/strict";
import { verifyNonprodQueueDlq } from "../scripts/verify-nonprod-queue-dlq.mjs";

const accountId = "a1e4daaab4f7530b73066d440323d390";
const sourceQueueId = "3cf20668c6ad4f439e8e245fc44b9d4e";
const consumerId = "0123456789abcdef0123456789abcdef";
const sourceName = "vcs-agent-task-dispatch-nonprod";
const workerName = "vcs-agent-queue-consumer-nonprod";
const dlqName = "vcs-agent-task-dispatch-nonprod-dlq";
const databaseId = "436b1bbd-a360-40f4-9777-eb7c550e0c61";

function createFetch({
  workerBindings = [{ name: "DB", type: "d1", database_id: databaseId }],
  workerQueueReferences = [{ queue_consumer_id: consumerId, queue_id: sourceQueueId, queue_name: sourceName }],
  deploymentVersions = [{ version_id: "11111111-1111-4111-8111-111111111111", percentage: 100 }],
  consumerOverrides = {}
} = {}) {
  const requests = [];
  const consumer = {
    consumer_id: consumerId,
    queue_name: sourceName,
    type: "worker",
    dead_letter_queue: dlqName,
    settings: { max_retries: 3 },
    ...consumerOverrides
  };
  const fetchImpl = async (url, options) => {
    requests.push({ url, method: options.method });
    let payload;
    if (url.endsWith("/queues?page=1&per_page=100")) {
      payload = { success: true, result: [
        { queue_id: sourceQueueId, queue_name: sourceName, jurisdiction: "eu" },
        { queue_id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", queue_name: dlqName, jurisdiction: "eu" }
      ], result_info: { total_pages: 1 } };
    } else if (url.endsWith("/queues/" + sourceQueueId)) {
      payload = { success: true, result: {
        queue_id: sourceQueueId,
        queue_name: sourceName,
        jurisdiction: "eu",
        consumers: [{ ...consumer }]
      } };
    } else if (url.endsWith("/queues/" + sourceQueueId + "/consumers")) {
      payload = { success: true, result: [{ ...consumer }] };
    } else if (url.endsWith("/queues/" + sourceQueueId + "/consumers/" + consumerId)) {
      payload = { success: true, result: { ...consumer } };
    } else if (url.endsWith("/workers/workers/" + workerName)) {
      payload = { success: true, result: {
        id: workerName,
        name: workerName,
        deployed_on: "2026-12-29T12:00:00.000Z",
        references: { queues: workerQueueReferences }
      } };
    } else if (url.endsWith("/workers/scripts/" + workerName + "/deployments")) {
      payload = { success: true, result: { deployments: [{ versions: deploymentVersions }] } };
    } else if (url.includes("/workers/workers/" + workerName + "/versions/")) {
      payload = { success: true, result: { bindings: workerBindings } };
    } else {
      throw new Error("Unexpected read endpoint");
    }
    return { ok: true, status: 200, async json() { return payload; } };
  };
  return { fetchImpl, requests };
}

test("verifies the exact Worker and deployed D1 binding when Queue APIs omit script_name", async () => {
  const { fetchImpl, requests } = createFetch();
  const result = await verifyNonprodQueueDlq({ token: "test-token", fetchImpl });

  assert.equal(result.verified, true);
  assert.equal(result.verificationStatus, "verified");
  assert.equal(result.consumerIdentityVerified, true);
  assert.equal(result.workerScriptVerified, true);
  assert.equal(result.workerQueueReferenceVerified, true);
  assert.equal(result.workerDatabaseBindingVerified, true);
  assert.equal(result.activeWorkerVersionCount, 1);
  assert.equal(result.identityEvidence, "worker_queue_consumer_reference");
  assert.equal(result.deadLetterQueue, dlqName);
  assert.equal(result.maxRetries, 3);
  assert.ok(requests.some(request => request.url.endsWith(
    "/accounts/" + accountId + "/workers/workers/" + workerName
  )));
  assert.ok(requests.some(request => request.url.endsWith(
    "/accounts/" + accountId + "/workers/scripts/" + workerName + "/deployments"
  )));
  assert.ok(requests.some(request => request.url.endsWith(
    "/accounts/" + accountId + "/workers/workers/" + workerName + "/versions/11111111-1111-4111-8111-111111111111"
  )));
  assert.ok(requests.every(request => request.method === "GET"));
});

test("verifies every active version in a gradual Worker deployment", async () => {
  const { fetchImpl, requests } = createFetch({
    deploymentVersions: [
      { version_id: "11111111-1111-4111-8111-111111111111", percentage: 75 },
      { version_id: "22222222-2222-4222-8222-222222222222", percentage: 25 }
    ]
  });
  const result = await verifyNonprodQueueDlq({ token: "test-token", fetchImpl });
  assert.equal(result.verified, true);
  assert.equal(result.activeWorkerVersionCount, 2);
  assert.ok(requests.some(request => request.url.endsWith(
    "/versions/11111111-1111-4111-8111-111111111111"
  )));
  assert.ok(requests.some(request => request.url.endsWith(
    "/versions/22222222-2222-4222-8222-222222222222"
  )));
});

test("identifies a missing Workers Scripts Read permission without exposing the token", async () => {
  const { fetchImpl } = createFetch();
  const deniedFetch = async (url, options) => {
    if (url.endsWith("/workers/workers/" + workerName)) {
      return {
        ok: false,
        status: 403,
        async json() { return { success: false, errors: [{ code: 10000, message: "Authentication error" }] }; }
      };
    }
    return fetchImpl(url, options);
  };
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "never-log-this-token", fetchImpl: deniedFetch }),
    error => {
      assert.match(error.message, /Workers Scripts Read permission/);
      assert.doesNotMatch(error.message, /never-log-this-token/);
      return true;
    }
  );
});

test("fails closed when the Worker reference does not match the exact source Queue consumer", async () => {
  const { fetchImpl } = createFetch({
    workerQueueReferences: [{
      queue_consumer_id: consumerId,
      queue_id: "ffffffffffffffffffffffffffffffff",
      queue_name: sourceName
    }]
  });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "test-token", fetchImpl }),
    /does not expose exactly one matching source Queue consumer reference/
  );
});

test("fails closed when active Worker versions do not account for all traffic", async () => {
  const { fetchImpl } = createFetch({
    deploymentVersions: [{ version_id: "11111111-1111-4111-8111-111111111111", percentage: 90 }]
  });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "test-token", fetchImpl }),
    /version allocation was malformed or incomplete/
  );
});

test("fails closed when the expected Worker script has the wrong D1 binding", async () => {
  const { fetchImpl } = createFetch({
    workerBindings: [{ name: "DB", type: "d1", database_id: "ffffffffffffffffffffffffffffffff" }]
  });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "test-token", fetchImpl }),
    /reviewed D1 binding did not resolve exactly once/
  );
});

test("does not use the Worker reference fallback to override a conflicting Queue consumer identity", async () => {
  const { fetchImpl } = createFetch({ consumerOverrides: { script_name: "unexpected-worker" } });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "test-token", fetchImpl }),
    /resolve exactly once without conflicting Worker names/
  );
});
