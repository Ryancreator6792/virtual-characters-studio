import test from "node:test";
import assert from "node:assert/strict";
import { verifyNonprodQueueDlq } from "../scripts/verify-nonprod-queue-dlq.mjs";

const sourceQueue = {
  id: "3cf20668c6ad4f439e8e245fc44b9d4e",
  queue_name: "vcs-agent-task-dispatch-nonprod",
  jurisdiction: "eu",
  consumers: [{
    queue_name: "vcs-agent-task-dispatch-nonprod",
    script_name: "vcs-agent-queue-consumer-nonprod",
    type: "worker",
    dead_letter_queue: "vcs-agent-task-dispatch-nonprod-dlq",
    settings: { max_retries: 3 }
  }]
};

const dlq = {
  queue_name: "vcs-agent-task-dispatch-nonprod-dlq",
  jurisdiction: "eu"
};

function fakeFetch(responses, requests = []) {
  return async (url, options) => {
    requests.push({ url, method: options.method, authorization: options.headers.Authorization });
    const payload = url.includes("/queues/3cf20668c6ad4f439e8e245fc44b9d4e")
      ? responses.source
      : responses.inventory;
    return {
      ok: responses.ok !== false,
      status: responses.status ?? 200,
      async json() { return payload; }
    };
  };
}

function validResponses(overrides = {}) {
  return {
    source: { success: true, result: sourceQueue },
    inventory: { success: true, result: [sourceQueue, dlq], result_info: { total_pages: 1 } },
    ...overrides
  };
}

test("verifies the dedicated Nonprod consumer and same-jurisdiction DLQ using GET only", async () => {
  const requests = [];
  const result = await verifyNonprodQueueDlq({
    token: "test-token",
    fetchImpl: fakeFetch(validResponses(), requests)
  });

  assert.equal(result.verified, true);
  assert.equal(result.verificationMode, "read-only");
  assert.equal(result.deadLetterQueue, "vcs-agent-task-dispatch-nonprod-dlq");
  assert.equal(result.jurisdiction, "eu");
  assert.equal(requests.length, 2);
  assert.ok(requests.every(request => request.method === "GET"));
  assert.ok(requests.every(request => request.authorization === "Bearer test-token"));
});

test("fails closed when the consumer does not reference the expected DLQ", async () => {
  const source = structuredClone(sourceQueue);
  source.consumers[0].dead_letter_queue = "unexpected-queue";
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({ source: { success: true, result: source } }))
    }),
    /not configured with the expected DLQ/
  );
});

test("fails closed when the DLQ is missing from the account inventory", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        inventory: { success: true, result: [sourceQueue], result_info: { total_pages: 1 } }
      }))
    }),
    /does not exist in the Nonprod account/
  );
});

test("fails closed when source and DLQ jurisdictions differ", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        inventory: {
          success: true,
          result: [sourceQueue, { ...dlq, jurisdiction: "us" }],
          result_info: { total_pages: 1 }
        }
      }))
    }),
    /jurisdiction does not match/
  );
});

test("fails closed when retry configuration differs from the reviewed value", async () => {
  const source = structuredClone(sourceQueue);
  source.consumers[0].settings.max_retries = 4;
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({ source: { success: true, result: source } }))
    }),
    /retry limit does not match/
  );
});

test("rejects missing credentials before making a request", async () => {
  let called = false;
  await assert.rejects(
    verifyNonprodQueueDlq({
      fetchImpl: async () => { called = true; }
    }),
    /API token is required/
  );
  assert.equal(called, false);
});

test("does not expose response error details or credentials in thrown API errors", async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 403,
    async json() {
      return {
        success: false,
        errors: [{ code: 9109, message: "sensitive provider detail" }]
      };
    }
  });
  await assert.rejects(
    verifyNonprodQueueDlq({ token: "never-print-this-token", fetchImpl }),
    error => {
      assert.match(error.message, /HTTP 403/);
      assert.match(error.message, /9109/);
      assert.equal(error.message.includes("never-print-this-token"), false);
      assert.equal(error.message.includes("sensitive provider detail"), false);
      return true;
    }
  );
});
