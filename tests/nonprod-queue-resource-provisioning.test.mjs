import test from "node:test";
import assert from "node:assert/strict";
import { provisionNonprodQueueResources } from "../scripts/provision-agent-queue-nonprod-resources.mjs";

const database = { name: "vcs-agent-queue-nonprod", uuid: "d1-test-uuid" };
const queue = { queue_name: "vcs-agent-task-dispatch-nonprod", queue_id: "queue-test-id" };

function response(result, status = 200, resultInfo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return {
        success: status >= 200 && status < 300,
        result,
        ...(resultInfo === undefined ? {
          result_info: { count: result.length, page: 1, per_page: 10000, total_count: result.length, total_pages: 1 }
        } : { result_info: resultInfo })
      };
    }
  };
}

function pageFrom(url) {
  return Number(new URL(url).searchParams.get("page") || "1");
}

test("reuses exact existing non-production resources without creating or deleting", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method || "GET" });
    if (url.includes("/d1/database?")) return response([database]);
    if (url.includes("/queues?")) return response([queue], 200, {
      count: 1, page: 1, per_page: 500, total_count: 1, total_pages: 1
    });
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

test("creates only the two exact non-production resources when complete inventories are empty", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
    if (method === "GET" && url.includes("/d1/database?")) return response([]);
    if (method === "GET" && url.includes("/queues?")) {
      return response([], 200, { count: 0, page: 1, per_page: 500, total_count: 0, total_pages: 0 });
    }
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

test("reads all inventory pages before reusing a resource found beyond page one", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    calls.push({ url, method });
    if (method !== "GET") throw new Error("No writes expected");
    const page = pageFrom(url);
    if (url.includes("/d1/database?")) {
      return page === 1
        ? response([{ name: "unrelated-database", uuid: "other" }], 200, {
            count: 1, page: 1, per_page: 1, total_count: 2
          })
        : response([database], 200, {
            count: 1, page: 2, per_page: 1, total_count: 2
          });
    }
    if (url.includes("/queues?")) {
      return response([queue], 200, {
        count: 1, page: 1, per_page: 500, total_count: 1, total_pages: 1
      });
    }
    throw new Error("Unexpected API path");
  };

  const result = await provisionNonprodQueueResources({ token: "test-token", fetchImpl });

  assert.equal(result.database.created, false);
  assert.equal(result.database.id, database.uuid);
  assert.equal(result.queue.created, false);
  assert.equal(calls.filter(call => call.url.includes("/d1/database?")).length, 2);
  assert.equal(calls.every(call => call.method === "GET"), true);
});

test("fails closed before any write when inventory pagination metadata is missing", async () => {
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST" || options.method === "DELETE") writes += 1;
    if (url.includes("/d1/database?")) {
      return response([], 200, undefined);
    }
    if (url.includes("/queues?")) {
      return response([], 200, { count: 0, page: 1, per_page: 500, total_count: 0, total_pages: 0 });
    }
    throw new Error("Unexpected API path");
  };

  // Explicitly replace the default metadata for the D1 response with an incomplete payload.
  const incompleteFetch = async (url, options = {}) => {
    if (url.includes("/d1/database?")) {
      return {
        ok: true,
        status: 200,
        async json() { return { success: true, result: [] }; }
      };
    }
    return fetchImpl(url, options);
  };

  await assert.rejects(
    provisionNonprodQueueResources({ token: "test-token", fetchImpl: incompleteFetch }),
    /pagination metadata is missing/
  );
  assert.equal(writes, 0);
});

test("fails closed when inventory access fails", async () => {
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST" || options.method === "DELETE") writes += 1;
    if (url.includes("/d1/database?")) return response([], 403);
    return response([], 200, { count: 0, page: 1, per_page: 500, total_count: 0, total_pages: 0 });
  };

  await assert.rejects(
    provisionNonprodQueueResources({ token: "test-token", fetchImpl }),
    /Cloudflare inventory request failed/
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
