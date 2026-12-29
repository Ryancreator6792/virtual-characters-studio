const ACCOUNT_ID = "a1e4daaab4f7530b73066d440323d390";
const SOURCE_QUEUE_NAME = "vcs-agent-task-dispatch-nonprod";
const CONSUMER_NAME = "vcs-agent-queue-consumer-nonprod";
const DLQ_NAME = "vcs-agent-task-dispatch-nonprod-dlq";
const EXPECTED_D1_DATABASE_ID = "436b1bbd-a360-40f4-9777-eb7c550e0c61";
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

function valuesFor(records, selector) {
  return [...new Set(records.map(selector).filter(value =>
    value !== undefined && value !== null && value !== ""
  ))];
}

function safeConsumerInventorySummary(records) {
  return records.map(item => ({
    consumerIdPresent: typeof item?.consumer_id === "string" && item.consumer_id.length > 0,
    queueName: typeof item?.queue_name === "string" ? item.queue_name : null,
    scriptName: typeof item?.script_name === "string" ? item.script_name : null,
    type: typeof item?.type === "string" ? item.type : null,
    deadLetterQueue: typeof item?.dead_letter_queue === "string" ? item.dead_letter_queue : null,
    maxRetries: Number.isInteger(item?.settings?.max_retries) ? item.settings.max_retries : null
  }));
}

function safeResolvedConsumerSummary(records) {
  return records.map(({ records: sources, consumer }) => ({
    consumerIdPresent: true,
    scriptNameCandidates: valuesFor(sources, item => item?.script_name),
    queueNameCandidates: valuesFor(sources, item => item?.queue_name),
    typeCandidates: valuesFor(sources, item => item?.type),
    deadLetterQueueCandidates: valuesFor(sources, item => item?.dead_letter_queue),
    maxRetriesCandidates: valuesFor(sources, item => item?.settings?.max_retries),
    resolvedScriptName: consumer.script_name,
    resolvedQueueName: consumer.queue_name,
    resolvedType: consumer.type,
    resolvedDeadLetterQueue: consumer.dead_letter_queue,
    resolvedMaxRetries: consumer.settings?.max_retries ?? null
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

async function getWorkerScriptSettings(token, fetchImpl) {
  let payload;
  try {
    payload = await cloudflareGet(
      "/accounts/" + ACCOUNT_ID + "/workers/scripts/" + CONSUMER_NAME + "/settings",
      token,
      fetchImpl
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Cloudflare API error.";
    if (/HTTP 403|API codes 10000|API codes 9109/.test(message)) {
      throw new Error(
        "Cloudflare accepted the Queue read checks but denied the Worker settings read. " +
        "Check that this token has account-scoped Workers Scripts Read permission for the VCS account. " +
        "No token value is logged. Original response: " + message
      );
    }
    throw error;
  }
  assert(
    payload.result && typeof payload.result === "object",
    "Cloudflare Worker settings response was malformed."
  );
  return payload.result;
}

function resolveConsumer(records) {
  const scriptNames = valuesFor(records, item => item?.script_name);
  const queueNames = valuesFor(records, item => item?.queue_name);
  const types = valuesFor(records, item => item?.type);
  const deadLetterQueues = valuesFor(records, item => item?.dead_letter_queue);
  const maxRetries = valuesFor(records, item => item?.settings?.max_retries);
  return {
    script_name: scriptNames.length === 1 ? scriptNames[0] : null,
    queue_name: queueNames.length === 1 ? queueNames[0] : null,
    type: types.length === 1 ? types[0] : null,
    dead_letter_queue: deadLetterQueues.length === 1 ? deadLetterQueues[0] : null,
    settings: { max_retries: maxRetries.length === 1 ? maxRetries[0] : null }
  };
}

function verifyWorkerScriptSettings(settings) {
  const bindings = Array.isArray(settings.bindings) ? settings.bindings : [];
  const d1Bindings = bindings.filter(binding =>
    binding?.type === "d1" &&
    binding?.name === "DB" &&
    (binding?.database_id ?? binding?.id) === EXPECTED_D1_DATABASE_ID
  );
  assert(
    d1Bindings.length === 1,
    "The expected Nonprod Worker script exists but its reviewed D1 binding did not resolve exactly once."
  );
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
  const sourceQueueId = queueId(sourceMatches[0]);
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
  const queueDetailConsumers = Array.isArray(source.consumers) ? source.consumers : [];
  // Cloudflare currently marks script_name optional in Queue consumer responses.
  // Reconcile every read representation and never infer a missing identity.
  const recordsById = new Map();
  for (const item of [...queueDetailConsumers, ...consumers]) {
    if (
      typeof item?.consumer_id !== "string" ||
      !/^[a-f0-9]{32}$/i.test(item.consumer_id)
    ) continue;
    const records = recordsById.get(item.consumer_id) ?? [];
    records.push(item);
    recordsById.set(item.consumer_id, records);
  }

  const workerCandidates = [...recordsById.entries()].filter(([, records]) =>
    records.some(item => item.type === "worker") &&
    valuesFor(records, item => item.queue_name).every(name => name === SOURCE_QUEUE_NAME)
  );
  const resolvedConsumers = [];
  for (const [consumerId, records] of workerCandidates) {
    const detail = await getQueueConsumer(sourceQueueId, consumerId, token, fetchImpl);
    const allRecords = [...records, detail];
    resolvedConsumers.push({
      records: allRecords,
      consumer: resolveConsumer(allRecords)
    });
  }

  const diagnostics = {
    queueDetailConsumerCount: queueDetailConsumers.length,
    consumerInventoryCount: consumers.length,
    workerCandidateCount: workerCandidates.length,
    expected: {
      scriptName: CONSUMER_NAME,
      type: "worker",
      queueName: SOURCE_QUEUE_NAME,
      deadLetterQueue: DLQ_NAME,
      maxRetries: EXPECTED_MAX_RETRIES
    },
    observed: safeResolvedConsumerSummary(resolvedConsumers),
    unresolvableInventory: safeConsumerInventorySummary(
      [...queueDetailConsumers, ...consumers].filter(item =>
        item?.type === "worker" && !recordsById.has(item?.consumer_id)
      )
    )
  };

  assert(
    resolvedConsumers.length === 1,
    "The Nonprod Queue Worker consumer must resolve exactly once. Safe diagnostics: " +
    JSON.stringify(diagnostics)
  );
  const { records: consumerRecords, consumer } = resolvedConsumers[0];
  const scriptNameCandidates = valuesFor(consumerRecords, item => item?.script_name);
  assert(
    scriptNameCandidates.length === 0 ||
    (scriptNameCandidates.length === 1 && scriptNameCandidates[0] === CONSUMER_NAME),
    "Cloudflare Queue consumer identity must resolve exactly once without conflicting Worker names. Safe diagnostics: " +
    JSON.stringify(diagnostics)
  );
  assert(consumer.type === "worker", "The source Queue consumer is not a Worker consumer.");
  assert(
    consumer.queue_name === null || consumer.queue_name === SOURCE_QUEUE_NAME,
    "The source Queue consumer references an unexpected Queue."
  );
  assert(consumer.dead_letter_queue === DLQ_NAME, "The source consumer is not configured with the expected DLQ.");
  assert(
    consumer.settings && consumer.settings.max_retries === EXPECTED_MAX_RETRIES,
    "The source consumer retry limit does not match the expected value."
  );

  let consumerIdentityVerified = scriptNameCandidates.length === 1;
  let workerScriptVerified = false;
  let workerDatabaseBindingVerified = false;
  if (!consumerIdentityVerified) {
    // The Queue API has omitted script_name from all three read surfaces in
    // this account. Verify the expected Worker exists and carries its reviewed
    // Nonprod D1 binding, but report the Queue-to-Worker link as unverified.
    const workerSettings = await getWorkerScriptSettings(token, fetchImpl);
    verifyWorkerScriptSettings(workerSettings);
    workerScriptVerified = true;
    workerDatabaseBindingVerified = true;
  }

  const dlqMatches = queues.filter(queue => queue.queue_name === DLQ_NAME);
  assert(dlqMatches.length === 1, "The configured Dead Letter Queue must resolve to exactly one Nonprod Queue.");
  const dlq = dlqMatches[0];
  assert(
    typeof source.jurisdiction === "string" &&
    dlq.jurisdiction === source.jurisdiction,
    "The Dead Letter Queue jurisdiction does not match its source Queue."
  );

  return {
    verified: consumerIdentityVerified,
    verificationStatus: consumerIdentityVerified ? "verified" : "partially_verified",
    accountId: ACCOUNT_ID,
    sourceQueue: SOURCE_QUEUE_NAME,
    sourceQueueId,
    consumer: CONSUMER_NAME,
    consumerIdentityVerified,
    workerScriptVerified,
    workerDatabaseBindingVerified,
    identityLimitation: consumerIdentityVerified
      ? null
      : "Cloudflare omitted script_name from all Queue consumer read APIs; the Worker script and its D1 binding were verified independently, but the Queue-to-Worker identity link remains unverified.",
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
