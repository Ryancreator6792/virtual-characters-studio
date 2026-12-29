const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const SOURCE_QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const CONSUMER_NAME = "vcs-agent-queue-consumer-nonprod";
const DLQ_NAME = "vcs-agent-task-dispatch-nonprod-dlq";
const EXPECTED_MAX_RETRIES = 3;
const API_BASE = "https://api.cloudflare.com/client/v4";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function queueId(queue) {
  return typeof queue?.queue_id === "string" ? queue.queue_id : queue?.id;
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

async function listQueues(token, fetchImpl) {
  const queues = [];
  for (let page = 1; page <= 20; page += 1) {
    const payload = await cloudflareGet(
      "/accounts/" + ACCOUNT_ID + "/queues?page=" + page + "&per_page=100",
      token,
      fetchImpl
    );
    assert(Array.isArray(payload.result), "Cloudflare Queue inventory response was malformed.");
    queues.push(...payload.result);
    const totalPages = Number(payload.result_info?.total_pages ?? 1);
    if (page >= totalPages) return queues;
  }
  throw new Error("Cloudflare Queue inventory exceeded the safe pagination limit.");
}

function safeConsumerInventorySummary(consumers) {
  return consumers.map(item => ({
    consumerIdPresent: typeof item?.consumer_id === "string" && item.consumer_id.length > 0,
    queueName: typeof item?.queue_name === "string" ? item.queue_name : null,
    scriptName: typeof item?.script_name === "string" ? item.script_name : null,
    type: typeof item?.type === "string" ? item.type : null,
    deadLetterQueue: typeof item?.dead_letter_queue === "string" ? item.dead_letter_queue : null,
    maxRetries: Number.isInteger(item?.settings?.max_retries) ? item.settings.max_retries : null
  }));
}

async function listQueueConsumers(queueIdValue, token, fetchImpl) {
  const payload = await cloudflareGet(
    "/accounts/" + ACCOUNT_ID + "/queues/" + queueIdValue + "/consumers",
    token,
    fetchImpl
  );
  assert(Array.isArray(payload.result), "Cloudflare Queue consumer inventory response was malformed.");
  return payload.result;
}

async function getQueueConsumer(queueIdValue, consumerId, token, fetchImpl) {
  const payload = await cloudflareGet(
    "/accounts/" + ACCOUNT_ID + "/queues/" + queueIdValue + "/consumers/" + consumerId,
    token,
    fetchImpl
  );
  assert(
    payload.result && typeof payload.result === "object",
    "Cloudflare Queue consumer detail response was malformed."
  );
  return payload.result;
}

export async function verifyNonprodQueueDlq({
  token,
  fetchImpl = globalThis.fetch
} = {}) {
  assert(typeof token === "string" && token.length > 0, "Cloudflare API token is required.");
  assert(typeof fetchImpl === "function", "A fetch implementation is required.");

  const queues = await listQueues(token, fetchImpl);
  const sourceMatches = queues.filter(queue => queue.queue_name === SOURCE_QUEUE_NAME);
  assert(sourceMatches.length === 1, "The source Queue name must resolve to exactly one Nonprod Queue.");
  const sourceInventoryEntry = sourceMatches[0];
  const sourceQueueId = queueId(sourceInventoryEntry);
  assert(
    typeof sourceQueueId === "string" && /^[a-f0-9]{32}$/i.test(sourceQueueId),
    "The source Queue inventory entry did not contain a valid Queue ID."
  );

  const sourcePayload = await cloudflareGet(
    "/accounts/" + ACCOUNT_ID + "/queues/" + sourceQueueId,
    token,
    fetchImpl
  );
  const source = sourcePayload.result;
  assert(
    source && queueId(source) === sourceQueueId,
    "The discovered source Queue ID did not match the Queue detail response."
  );
  assert(source.queue_name === SOURCE_QUEUE_NAME, "The configured source Queue name did not match.");

  const consumers = await listQueueConsumers(sourceQueueId, token, fetchImpl);
  // The list endpoint can omit optional script_name. Resolve each safely
  // identified Worker consumer through Cloudflare's detail endpoint before
  // making an identity decision. Consumer IDs are used only in the request
  // path and are never emitted in logs or verification output.
  const workerCandidates = consumers.filter(item =>
    item.type === "worker" &&
    typeof item.consumer_id === "string" &&
    /^[a-f0-9]{32}$/i.test(item.consumer_id) &&
    (item.queue_name === undefined || item.queue_name === SOURCE_QUEUE_NAME)
  );
  const resolvedConsumers = [];
  for (const item of workerCandidates) {
    const detail = await getQueueConsumer(sourceQueueId, item.consumer_id, token, fetchImpl);
    resolvedConsumers.push(detail);
  }
  const consumerMatches = resolvedConsumers.filter(item =>
    item.script_name === CONSUMER_NAME &&
    item.type === "worker" &&
    (item.queue_name === undefined || item.queue_name === SOURCE_QUEUE_NAME)
  );
  assert(
    consumerMatches.length === 1,
    "The dedicated Nonprod Worker consumer must resolve exactly once from Cloudflare's consumer detail API. " +
    "Safe inventory diagnostics: " + JSON.stringify({
      consumerCount: consumers.length,
      workerCandidateCount: workerCandidates.length,
      expected: {
        scriptName: CONSUMER_NAME,
        type: "worker",
        queueName: SOURCE_QUEUE_NAME,
        deadLetterQueue: DLQ_NAME,
        maxRetries: EXPECTED_MAX_RETRIES
      },
      observed: safeConsumerInventorySummary(resolvedConsumers)
    })
  );
  const consumer = consumerMatches[0];
  assert(consumer.dead_letter_queue === DLQ_NAME, "The source consumer is not configured with the expected DLQ.");
  assert(
    consumer.settings && consumer.settings.max_retries === EXPECTED_MAX_RETRIES,
    "The source consumer retry limit does not match the expected value."
  );

  const dlqMatches = queues.filter(queue => queue.queue_name === DLQ_NAME);
  assert(dlqMatches.length === 1, "The configured Dead Letter Queue must resolve to exactly one Nonprod Queue.");
  const dlq = dlqMatches[0];
  assert(
    typeof source.jurisdiction === "string" &&
    dlq.jurisdiction === source.jurisdiction,
    "The Dead Letter Queue jurisdiction does not match its source Queue."
  );

  return {
    verified: true,
    accountId: ACCOUNT_ID,
    sourceQueue: SOURCE_QUEUE_NAME,
    sourceQueueId,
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
