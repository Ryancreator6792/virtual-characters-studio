const MAX_QUEUE_RETRY_DELAY_SECONDS = 43_200;

function validateRetryDelay(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_QUEUE_RETRY_DELAY_SECONDS
  ) {
    throw new Error("retryDelaySeconds must be between 1 and 43200.");
  }
  return value;
}

/**
 * Applies Cloudflare Queue ack/retry semantics to one batch.
 *
 * The caller supplies the trusted message-consumer function. This adapter
 * deliberately does not configure a Queue binding, execute tasks, or access D1.
 * Messages with unknown outcomes are retried; only an explicit
 * acknowledged === true result is acknowledged.
 */
export async function processAgentTaskQueueBatch({
  batch,
  consumeMessage,
  retryDelaySeconds = 30
} = {}) {
  if (!batch || !Array.isArray(batch.messages)) {
    throw new Error("A valid Queue batch with a messages array is required.");
  }
  if (typeof consumeMessage !== "function") {
    throw new Error("A trusted consumeMessage function is required.");
  }

  const delaySeconds = validateRetryDelay(retryDelaySeconds);

  // Validate the whole batch before taking any per-message action.
  for (const message of batch.messages) {
    if (
      !message ||
      typeof message.ack !== "function" ||
      typeof message.retry !== "function"
    ) {
      throw new Error("Every Queue message must provide ack and retry functions.");
    }
  }

  let acknowledged = 0;
  let retried = 0;

  for (const message of batch.messages) {
    let outcome = null;
    try {
      outcome = await consumeMessage(message.body);
    } catch {
      // Unknown outcomes must remain retryable; never infer success from a throw.
    }

    if (outcome?.acknowledged === true) {
      await message.ack();
      acknowledged += 1;
    } else {
      await message.retry({ delaySeconds });
      retried += 1;
    }
  }

  return {
    received: batch.messages.length,
    acknowledged,
    retried
  };
}
