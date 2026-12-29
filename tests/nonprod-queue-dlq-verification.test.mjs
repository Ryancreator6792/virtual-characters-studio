import test from "node:test";
import assert from "node:assert/strict";
import { verifyNonprodQueueDlq } from "../scripts/verify-nonprod-queue-dlq.mjs";

const SOURCE_QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const sourceQueue = {
  queue_id: SOURCE_QUEUE_ID,
  queue_name: "vcs-agent-task-dispatch-nonprod",
  jurisdiction: "eu"
};

const consumer = {
  consumer_id: "0123456789abcdef0123456789abcdef",
  queue_name: "vcs-agent-task-dispatch-nonprod",
  script_name: "vcs-agent-queue-consumer-nonprod",
  type: "worker",
  dead_letter_queue: "vcs-agent-task-dispatch-nonprod-dlq",
  settings: { max_retries: 3 }
};

const dlq = {
  queue_id: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
  queue_name: "vcs-agent-task-dispatch-nonprod-dlq",
  jurisdiction: "eu"
};

function fakeFetch(responses, requests = []) {
  return async (url, options) => {
    requests.push({ url, method: options.method, authorization: options.headers.Authorization });
    const consumerDetailPrefix = "/queues/" + SOURCE_QUEUE_ID + "/consumers/";
    const payload = url.includes(consumerDetailPrefix)
      ? (responses.consumerDetail ?? {
          success: true,
          result: { ...consumer, ...responses.consumers.result[0] }
        })
      : url.endsWith("/queues/" + SOURCE_QUEUE_ID + "/consumers")
        ? responses.consumers
        : url.endsWith("/queues/" + SOURCE_QUEUE_ID)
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
    consumers: {
      success: true,
      result: [{
        consumer_id: consumer.consumer_id,
        queue_name: consumer.queue_name,
        type: consumer.type,
        dead_letter_queue: consumer.dead_letter_queue,
        settings: consumer.settings
      }]
    },
    inventory: { success: true, result: [sourceQueue, dlq], result_info: { total_pages: 1 } },
    ...overrides
  };
}

test("discovers Queue ID and uses read-only consumer APIs with GET only", async () => {
  const requests = [];
  const result = await verifyNonprodQueueDlq({
    token: "test-token",
    fetchImpl: fakeFetch(validResponses(), requests)
  });

  assert.equal(result.verified, true);
  assert.equal(result.verificationMode, "read-only");
  assert.equal(result.sourceQueueId, SOURCE_QUEUE_ID);
  assert.equal(result.deadLetterQueue, "vcs-agent-task-dispatch-nonprod-dlq");
  assert.equal(result.jurisdiction, "eu");
  assert.equal(requests.length, 4);
  assert.ok(requests[0].url.includes("/queues?page=1&per_page=100"));
  assert.ok(requests[1].url.endsWith("/queues/" + SOURCE_QUEUE_ID));
  assert.ok(requests[2].url.endsWith("/queues/" + SOURCE_QUEUE_ID + "/consumers"));
  assert.ok(requests[3].url.endsWith("/queues/" + SOURCE_QUEUE_ID + "/consumers/" + consumer.consumer_id));
  assert.ok(requests.every(request => request.method === "GET"));
  assert.ok(requests.every(request => request.authorization === "Bearer test-token"));
});

test("fails closed when the source Queue name is missing or ambiguous", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        inventory: { success: true, result: [dlq], result_info: { total_pages: 1 } }
      }))
    }),
    /source Queue name must resolve to exactly one/
  );
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        inventory: { success: true, result: [sourceQueue, { ...sourceQueue, queue_id: "11111111111111111111111111111111" }, dlq], result_info: { total_pages: 1 } }
      }))
    }),
    /source Queue name must resolve to exactly one/
  );
});

test("fails closed when the discovered source Queue ID is malformed", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        inventory: { success: true, result: [{ ...sourceQueue, queue_id: undefined, id: undefined }, dlq], result_info: { total_pages: 1 } }
      }))
    }),
    /did not contain a valid Queue ID/
  );
});

test("fails closed when the dedicated consumer does not reference the expected DLQ", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        consumers: { success: true, result: [{ ...consumer, dead_letter_queue: "unexpected-queue" }] }
      }))
    }),
    /not configured with the expected DLQ/
  );
});

test("fails closed when the dedicated consumer is missing or ambiguous", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        consumers: { success: true, result: [] }
      }))
    }),
    /must resolve exactly once/
  );
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        consumers: { success: true, result: [consumer, { ...consumer, consumer_id: "fedcba9876543210fedcba9876543210" }] }
      }))
    }),
    /must resolve exactly once/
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
    /Dead Letter Queue must resolve to exactly one/
  );
});

test("accepts omitted jurisdiction metadata as the default global jurisdiction", async () => {
  const globalSource = { ...sourceQueue };
  const globalDlq = { ...dlq };
  delete globalSource.jurisdiction;
  delete globalDlq.jurisdiction;
  const result = await verifyNonprodQueueDlq({
    token: "test-token",
    fetchImpl: fakeFetch(validResponses({
      source: { success: true, result: globalSource },
      inventory: {
        success: true,
        result: [globalSource, globalDlq],
        result_info: { total_pages: 1 }
      }
    }))
  });
  assert.equal(result.verified, true);
  assert.equal(result.jurisdiction, "global");
});

test("accepts explicit null jurisdiction metadata as the default global jurisdiction", async () => {
  const globalSource = { ...sourceQueue, jurisdiction: null };
  const globalDlq = { ...dlq, jurisdiction: null };
  const result = await verifyNonprodQueueDlq({
    token: "test-token",
    fetchImpl: fakeFetch(validResponses({
      source: { success: true, result: globalSource },
      inventory: {
        success: true,
        result: [globalSource, globalDlq],
        result_info: { total_pages: 1 }
      }
    }))
  });
  assert.equal(result.verified, true);
  assert.equal(result.jurisdiction, "global");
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
    error => {
      assert.match(error.message, /jurisdiction does not match/);
      assert.match(error.message, /"sourceJurisdiction":"eu"/);
      assert.match(error.message, /"deadLetterQueueJurisdiction":"us"/);
      assert.equal(error.message.includes("test-token"), false);
      return true;
    }
  );
});

test("fails closed when retry configuration differs from the reviewed value", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        consumers: { success: true, result: [{ ...consumer, settings: { max_retries: 4 } }] }
      }))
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

test("reports sanitized consumer identity fields when the expected Worker is not found", async () => {
  const mismatchedConsumer = {
    consumer_id: "0123456789abcdef0123456789abcdef",
    queue_name: "vcs-agent-task-dispatch-nonprod",
    script_name: "unexpected-worker",
    type: "worker",
    dead_letter_queue: "unexpected-dlq",
    settings: { max_retries: 5 }
  };
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "do-not-print-this-token",
      fetchImpl: fakeFetch(validResponses({
        consumers: { success: true, result: [mismatchedConsumer] }
      }))
    }),
    error => {
      assert.match(error.message, /Safe diagnostics/);
      assert.match(error.message, /unexpected-worker/);
      assert.match(error.message, /unexpected-dlq/);
      assert.match(error.message, /"maxRetriesCandidates":\[5\]/);
      assert.equal(error.message.includes("do-not-print-this-token"), false);
      assert.equal(error.message.includes("0123456789abcdef0123456789abcdef"), false);
      return true;
    }
  );
});

test("uses Queue detail consumer identity when the dedicated consumer APIs omit script_name", async () => {
  const detailConsumer = { ...consumer };
  delete detailConsumer.script_name;
  const requests = [];
  const result = await verifyNonprodQueueDlq({
    token: "test-token",
    fetchImpl: fakeFetch(validResponses({
      source: { success: true, result: { ...sourceQueue, consumers: [consumer] } },
      consumerDetail: { success: true, result: detailConsumer }
    }), requests)
  });
  assert.equal(result.verified, true);
  assert.equal(result.consumer, "vcs-agent-queue-consumer-nonprod");
  assert.equal(requests.length, 4);
  assert.ok(requests.every(request => request.method === "GET"));
});

test("fails closed when Queue and consumer detail APIs disagree on Worker identity", async () => {
  await assert.rejects(
    verifyNonprodQueueDlq({
      token: "test-token",
      fetchImpl: fakeFetch(validResponses({
        source: { success: true, result: { ...sourceQueue, consumers: [{ ...consumer, script_name: "different-worker" }] } },
        consumerDetail: { success: true, result: consumer }
      }))
    }),
    error => {
      assert.match(error.message, /must resolve exactly once/);
      assert.match(error.message, /different-worker/);
      assert.match(error.message, /vcs-agent-queue-consumer-nonprod/);
      return true;
    }
  );
});
