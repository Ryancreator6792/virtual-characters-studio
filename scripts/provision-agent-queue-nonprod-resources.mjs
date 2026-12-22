const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const DATABASE_NAME = "vcs-agent-queue-nonprod";
const QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const API_BASE = "https://api.cloudflare.com/client/v4";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function cloudflareRequest(fetchImpl, token, path, options = {}) {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare returned non-JSON response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload?.success !== true) {
    const detail = Array.isArray(payload?.errors)
      ? payload.errors.map(item => item.message || item.code).join("; ")
      : "Unknown Cloudflare API error";
    throw new Error(`Cloudflare API request failed (HTTP ${response.status}): ${detail}`);
  }

  return payload.result;
}

async function cloudflareListRequest(fetchImpl, token, path) {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare returned non-JSON inventory response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload?.success !== true) {
    const detail = Array.isArray(payload?.errors)
      ? payload.errors.map(item => item.message || item.code).join("; ")
      : "Unknown Cloudflare API error";
    throw new Error(`Cloudflare inventory request failed (HTTP ${response.status}): ${detail}`);
  }

  assert(Array.isArray(payload.result), "Cloudflare inventory response was not an array.");
  assert(payload.result_info && typeof payload.result_info === "object",
    "Cloudflare inventory pagination metadata is missing; refusing to create resources.");
  return { items: payload.result, info: payload.result_info };
}

async function listAllPages(fetchImpl, token, path, perPage) {
  const items = [];
  let page = 1;
  let totalPages;

  do {
    const separator = path.includes("?") ? "&" : "?";
    const { items: pageItems, info } = await cloudflareListRequest(
      fetchImpl,
      token,
      `${path}${separator}page=${page}&per_page=${perPage}`
    );

    items.push(...pageItems);

    if (totalPages === undefined) {
      const reportedPerPage = Number(info.per_page);
      const reportedTotalCount = Number(info.total_count);
      const reportedTotalPages = Number(info.total_pages);

      if (Number.isInteger(reportedTotalPages) && reportedTotalPages >= 1) {
        totalPages = reportedTotalPages;
      } else {
        assert(Number.isFinite(reportedTotalCount) && reportedTotalCount >= 0,
          "Cloudflare inventory total_count is missing; refusing to create resources.");
        assert(Number.isFinite(reportedPerPage) && reportedPerPage >= 1,
          "Cloudflare inventory per_page is missing; refusing to create resources.");
        totalPages = Math.max(1, Math.ceil(reportedTotalCount / reportedPerPage));
      }
      assert(totalPages <= 10000, "Cloudflare inventory reported an unreasonable page count.");
    }

    page += 1;
  } while (page <= totalPages);

  return items;
}

async function listDatabases(fetchImpl, token) {
  return listAllPages(
    fetchImpl,
    token,
    `/accounts/${ACCOUNT_ID}/d1/database`,
    10000
  );
}

async function listQueues(fetchImpl, token) {
  return listAllPages(
    fetchImpl,
    token,
    `/accounts/${ACCOUNT_ID}/queues`,
    500
  );
}

export async function provisionNonprodQueueResources({
  token,
  fetchImpl = fetch,
  outputPath
} = {}) {
  assert(typeof token === "string" && token.trim().length > 0, "CLOUDFLARE_NONPROD_PROVISION_TOKEN is required.");
  assert(typeof fetchImpl === "function", "A fetch implementation is required.");

  // Read every inventory page before creating anything. Any incomplete or failed
  // inventory read aborts safely before the first write.
  const [databases, queues] = await Promise.all([
    listDatabases(fetchImpl, token),
    listQueues(fetchImpl, token)
  ]);

  const matchingDatabases = databases.filter(item => item.name === DATABASE_NAME);
  const matchingQueues = queues.filter(item => item.queue_name === QUEUE_NAME);
  assert(matchingDatabases.length <= 1, "Duplicate reserved D1 database names detected.");
  assert(matchingQueues.length <= 1, "Duplicate reserved Queue names detected.");

  let database;
  if (matchingDatabases.length === 1) {
    assert(matchingDatabases[0].uuid, "Existing D1 database is missing its UUID.");
    database = { created: false, name: DATABASE_NAME, id: matchingDatabases[0].uuid };
  } else {
    const created = await cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/d1/database`, {
      method: "POST",
      body: JSON.stringify({
        name: DATABASE_NAME,
        primary_location_hint: "weur",
        read_replication: { mode: "disabled" }
      })
    });
    assert(created?.name === DATABASE_NAME, "Unexpected D1 database name in create response.");
    assert(typeof created?.uuid === "string" && created.uuid.length > 0, "Missing D1 UUID in create response.");
    database = { created: true, name: DATABASE_NAME, id: created.uuid };
  }

  let queue;
  if (matchingQueues.length === 1) {
    assert(matchingQueues[0].queue_id, "Existing Queue is missing its queue ID.");
    queue = { created: false, name: QUEUE_NAME, id: matchingQueues[0].queue_id };
  } else {
    const created = await cloudflareRequest(fetchImpl, token, `/accounts/${ACCOUNT_ID}/queues`, {
      method: "POST",
      body: JSON.stringify({ queue_name: QUEUE_NAME })
    });
    assert(created?.queue_name === QUEUE_NAME, "Unexpected Queue name in create response.");
    assert(typeof created?.queue_id === "string" && created.queue_id.length > 0, "Missing Queue ID in create response.");
    queue = { created: true, name: QUEUE_NAME, id: created.queue_id };
  }

  const result = { accountId: ACCOUNT_ID, database, queue };

  if (outputPath) {
    const { appendFile } = await import("node:fs/promises");
    await appendFile(
      outputPath,
      `database_name=${database.name}\ndatabase_id=${database.id}\nqueue_name=${queue.name}\nqueue_id=${queue.id}\n`,
      "utf8"
    );
  }

  return result;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const result = await provisionNonprodQueueResources({
      token: process.env.CLOUDFLARE_NONPROD_PROVISION_TOKEN,
      outputPath: process.env.GITHUB_OUTPUT
    });
    console.log(JSON.stringify({
      accountId: result.accountId,
      database: { ...result.database, status: result.database.created ? "created" : "already-existed" },
      queue: { ...result.queue, status: result.queue.created ? "created" : "already-existed" }
    }, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Provisioning failed.");
    process.exitCode = 1;
  }
}
