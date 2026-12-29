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

function createFetch({ workerBindings = [{ name: "DB", type: "d1", database_id: databaseId }], consumerOverrides = {} } = {}) {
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
    } else if (url.endsWith("/workers/workers/" + workerName + "/versions/latest")) {
      payload = { success: true, result: { bindings: workerBindings } };
    } else {
      throw new Error("Unexpected read endpoint");
    }
    return { ok: true, status: 200, async json() { return payload; } };
  };
  return { fetchImpl, requests };
}

test("reports partial verification when Cloudflare omits script_name from every Queue API response", async () => {
  const { fetchImpl, requests } = createFetch();
  const result = await verifyNonprodQueueDlq({ token: "test-token", fetchImpl });

  assert.equal(result.verified, false);
  assert.equal(result.verificationStatus, "partially_verified");
  assert.equal(result.consumerIdentityVerified, false);
  assert.equal(result.workerScriptVerified, true);
  assert.equal(result.workerDatabaseBindingVerified, true);
  assert.match(result.identityLimitation, /Queue-to-Worker identity link remains unverified/);
  assert.equal(result.deadLetterQueue, dlqName);
  assert.equal(result.maxRetries, 3);
  assert.ok(requests.some(request => request.url.endsWith(
    "/accounts/" + accountId + "/workers/workers/" + workerName + "/versions/latest"
  )));
  assert.ok(requests.every(request => request.method === "GET"));
});

test("identifies a missing Workers Scripts Read permission without exposing the token", async () => {
  const { fetchImpl } = createFetch();
  const deniedFetch = async (url, options) => {
    if (url.endsWith("/workers/workers/" + workerName + "/versions/latest")) {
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

test("fails closed when the expected Worker script has the wrong D1 binding", async () => {
  const { fetchImpl } = createFetch({
    workerBindings: [{ name: "DB", type: "d1", database_id: "ffffffffffffffffffffffffffffffff" }]
  });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "test-token", fetchImpl }),
    /reviewed D1 binding did not resolve exactly once/
  );
});

test("does not use the Worker version fallback to override a conflicting Queue consumer identity", async () => {
  const { fetchImpl } = createFetch({ consumerOverrides: { script_name: "unexpected-worker" } });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "test-token", fetchImpl }),
    /resolve exactly once without conflicting Worker names/
  );
});
