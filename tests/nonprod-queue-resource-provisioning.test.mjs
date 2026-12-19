import test from "node:test";
import assert from "node:assert/strict";
import { provisionNonprodQueueResources } from "../scripts/provision-agent-queue-nonprod-resources.mjs";

const database = { name: "vcs-agent-queue-nonprod", uuid: "d1-test-uuid" };
const queue = { queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: "queue-test-id" };

function response(result, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return { success: true, result }; }
  };
}

test("reuses exact existing non-production resources without creating or deleting", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method || "GET" });
    if (url.endsWith("/d1/database")) return response([database]);
    if (url.endsWith("/queues")) return response([queue]);
    throw new Error("Unexpected API path");
  };

  const result = await provisionNonprodQueueResources({ token: "test-token", fetchImpl });

  assert.equal(result.database.id, database.uuid);
  assert.equal(result.database.created, false);
  assert.equal(result.queue.id, queue.queue_id);
  assert.equal(result.queue.created, false);
  assert.deepEqual(calls.map(call => call.method), ["GET", "GET"]);
  assert.equal(calls.some(call => call.method === "DELETE"), false);
});

test("creates only the two exact non-production resources when inventories are empty", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
    if (method === "GET" && url.endsWith("/d1/database")) return response([]);
    if (method === "GET" && url.endsWith("/queues")) return response([]);
    if (method === "POST" && url.endsWith("/d1/database")) {
      assert.equal(JSON.parse(options.body).name, database.name);
      return response(database);
    }
    if (method === "POST" && url.endsWith("/queues")) {
      assert.equal(JSON.parse(options.body).queue_name, queue.queue_name);
      return response(queue);
    }
    throw new Error("Unexpected API request");
  };

  const result = await provisionNonprodQueueResources({ token: "test-token", fetchImpl });

  assert.equal(result.database.created, true);
  assert.equal(result.queue.created, true);
  assert.deepEqual(calls.map(call => call.method), ["GET", "GET", "POST", "POST"]);
  assert.equal(calls.some(call => call.method === "DELETE"), false);
});

test("fails closed when inventory access fails", async () => {
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST" || options.method === "DELETE") writes += 1;
    if (url.endsWith("/d1/database")) return response([], 403);
    return response([]);
  };

  await assert.rejects(
    provisionNonprodQueueResources({ token: "test-token", fetchImpl }),
    /Cloudflare API request failed/
  );
  assert.equal(writes, 0);
});

test("requires a token before making any API request", async () => {
  let calls = 0;
  await assert.rejects(
    provisionNonprodQueueResources({ token: "", fetchImpl: async () => { calls += 1; } }),
    /CLOUDFLARE_NONPROD_PROVISION_TOKEN is required/
  );
  assert.equal(calls, 0);
});
