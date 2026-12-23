import { dispatchNextAgentTaskOutbox } from "./agent-task-outbox-dispatcher.js";
import { createCloudflareAgentQueueOutboxPublisher } from "./cloudflare-agent-queue-outbox-publisher.js";

const MAX_BATCH_SIZE = 10;
const MAX_ATTEMPTS = 8;

function boundedRetryAt({ attemptCount, now, random }) {
  if (!Number.isSafeInteger(attemptCount) || attemptCount < 1 || attemptCount > MAX_ATTEMPTS) {
    throw new Error("Outbox attempt count is outside the retry policy.");
  }
  if (typeof random !== "function") {
    throw new Error("A retry jitter source is required.");
  }
  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new Error("Retry jitter source must return a number in [0, 1).");
  }
  const exponentialSeconds = Math.min(900, 30 * (2 ** (attemptCount - 1)));
  // Equal-jitter backoff avoids synchronized retry bursts while retaining
  // a predictable lower bound and the existing 15-minute maximum delay.
  const delaySeconds = Math.floor(exponentialSeconds * (0.5 + sample * 0.5));
  return new Date(Date.parse(now) + delaySeconds * 1000).toISOString();
}

/**
 * Creates a bounded scheduled outbox dispatcher for the isolated Nonprod
 * resources. No work is performed until the returned function is invoked.
 */
export function createNonprodAgentQueueOutboxDispatcher({
  env,
  dispatch = dispatchNextAgentTaskOutbox,
  clock = () => new Date().toISOString(),
  retryRandom = Math.random,
  maxBatchSize = MAX_BATCH_SIZE
} = {}) {
  if (!env?.DB || typeof env.DB.prepare !== "function") {
    throw new Error("A valid Nonprod D1 binding is required.");
  }
  if (!env?.AGENT_TASK_QUEUE || typeof env.AGENT_TASK_QUEUE.send !== "function") {
    throw new Error("A valid Nonprod Queue producer binding is required.");
  }
  if (typeof dispatch !== "function" || typeof clock !== "function" || typeof retryRandom !== "function") {
    throw new Error("Trusted dispatch, clock, and retry jitter functions are required.");
  }
  if (!Number.isSafeInteger(maxBatchSize) || maxBatchSize < 1 || maxBatchSize > MAX_BATCH_SIZE) {
    throw new Error("maxBatchSize must be between 1 and 10.");
  }

  const publish = createCloudflareAgentQueueOutboxPublisher({
    queue: env.AGENT_TASK_QUEUE
  });

  return async function dispatchDueOutboxBatch() {
    const outcomes = [];
    for (let index = 0; index < maxBatchSize; index += 1) {
      const now = clock();
      const outcome = await dispatch({
        db: env.DB,
        publish,
        retryAt: ({ attemptCount, eventId, now: retryNow }) =>
          boundedRetryAt({ attemptCount, eventId, now: retryNow, random: retryRandom }),
        now,
        clock,
        maxAttempts: MAX_ATTEMPTS
      });
      outcomes.push(outcome);

      if (
        outcome?.reason === "no_due_event" ||
        outcome?.reason === "retry_policy_unavailable" ||
        outcome?.reason === "lease_lost" ||
        outcome?.reason === "published_ack_lost"
      ) {
        break;
      }
    }

    return {
      processed: outcomes.length,
      outcomes
    };
  };
}
