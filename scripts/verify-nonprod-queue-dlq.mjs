const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const SOURCE_QUEUE_ID = "3cf20668c6ad4f439e8e245fc44b9d4e";
const SOURCE_QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const CONSUMER_NAME = "vcs-agent-queue-consumer-nonprod";
const DLQ_NAME = "vcs-agent-task-dispatch-nonprod-dlq";
const EXPECTED_MAX_RETRIES = 3;
const API_BASE = "https://api.cloudflare.com/client/v4";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function cloudflareGet(path, token, fetchImpl) {
  const response = await fetchImpl(API_BASE + path, {
    method: "GET",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json"
    }
  });
  const payload = await response.json();
  if (!response.ok || payload.success !== true) {
    const codes = Array.isArray(payload.errors)
      ? payload.errors.map(error => error.code).filter(Number.isFinite)
      : [];
    throw new Error(
      "Cloudflare read request failed (HTTP " + response.status +
      (codes.length ? ", API codes " + codes.join(",") : "") + ")."
    );
  }
  return payload;
}

export async function verifyNonprodQueueDlq({
  token,
  fetchImpl = globalThis.fetch
} = {}) {
  assert(typeof token === "string" && token.length > 0, "Cloudflare API token is required.");
  assert(typeof fetchImpl === "function", "A fetch implementation is required.");

  const sourcePayload = await cloudflareGet(
    "/accounts/" + ACCOUNT_ID + "/queues/" + SOURCE_QUEUE_ID,
    token,
    fetchImpl
  );
  const source = sourcePayload.result;
  assert(source && source.id === SOURCE_QUEUE_ID, "The configured source Queue ID did not match.");
  assert(source.queue_name === SOURCE_QUEUE_NAME, "The configured source Queue name did not match.");

  const consumers = Array.isArray(source.consumers) ? source.consumers : [];
  const consumer = consumers.find(item =>
    item.queue_name === SOURCE_QUEUE_NAME &&
    item.script_name === CONSUMER_NAME &&
    item.type === "worker"
  );
  assert(consumer, "The dedicated Nonprod Worker consumer was not found on the source Queue.");
  assert(consumer.dead_letter_queue === DLQ_NAME, "The source consumer is not configured with the expected DLQ.");
  assert(
    consumer.settings && consumer.settings.max_retries === EXPECTED_MAX_RETRIES,
    "The source consumer retry limit does not match the expected value."
  );

  const queues = [];
  for (let page = 1; page <= 20; page += 1) {
    const listPayload = await cloudflareGet(
      "/accounts/" + ACCOUNT_ID + "/queues?page=" + page + "&per_page=100",
      token,
      fetchImpl
    );
    assert(Array.isArray(listPayload.result), "Cloudflare Queue inventory response was malformed.");
    queues.push(...listPayload.result);
    const totalPages = Number(listPayload.result_info?.total_pages ?? 1);
    if (page >= totalPages) break;
    assert(page < 20, "Cloudflare Queue inventory exceeded the safe pagination limit.");
  }

  const dlq = queues.find(queue => queue.queue_name === DLQ_NAME);
  assert(dlq, "The configured Dead Letter Queue does not exist in the Nonprod account.");
  assert(
    typeof source.jurisdiction === "string" &&
    dlq.jurisdiction === source.jurisdiction,
    "The Dead Letter Queue jurisdiction does not match its source Queue."
  );

  return {
    verified: true,
    accountId: ACCOUNT_ID,
    sourceQueue: SOURCE_QUEUE_NAME,
    sourceQueueId: SOURCE_QUEUE_ID,
    consumer: CONSUMER_NAME,
    deadLetterQueue: DLQ_NAME,
    jurisdiction: source.jurisdiction,
    maxRetries: consumer.settings.max_retries,
    verificationMode: "read-only"
  };
}

if (import.meta.url === "file://" + process.argv[1]) {
  try {
    const result = await verifyNonprodQueueDlq({
      token: process.env.CLOUDFLARE_API_TOKEN
    });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (error) {
    process.stderr.write("Nonprod DLQ verification failed: " + error.message + "\n");
    process.exitCode = 1;
  }
}
