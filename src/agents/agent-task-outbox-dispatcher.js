import {
  claimNextAgentTaskOutbox,
  markAgentTaskOutboxDelivered,
  releaseAgentTaskOutboxForRetry
} from "./agent-task-outbox-dispatch-store.js";

const MAX_RETRY_DELAY_MS = 15 * 60 * 1000;

function validTimestamp(value, field) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(field + " must be a valid timestamp.");
  }
  return date.toISOString();
}

/**
 * Delivers at most one outbox event through an injected transport.
 *
 * This module deliberately has no Cloudflare Queue binding and performs no
 * network I/O itself. The transport must treat idempotencyKey as its stable
 * deduplication key. Delivery is at-least-once: a transport timeout can occur
 * after acceptance, so consumers must deduplicate repeated deliveries.
 *
 * Lease credentials remain private to this function and are never included
 * in the transport envelope or returned result.
 */
export async function dispatchNextAgentTaskOutbox({
  db,
  publish,
  retryAt,
  now = Date.now(),
  clock = () => Date.now(),
  leaseMs = 30_000,
  maxAttempts = 8,
  cryptoProvider = globalThis.crypto
} = {}) {
  if (typeof publish !== "function") {
    throw new Error("A trusted outbox publish function is required.");
  }
  if (typeof retryAt !== "function") {
    throw new Error("A bounded retryAt policy function is required.");
  }
  if (typeof clock !== "function") {
    throw new Error("A trusted clock function is required.");
  }

  const nowIso = validTimestamp(now, "now");
  const claimed = await claimNextAgentTaskOutbox({
    db,
    now: nowIso,
    leaseMs,
    maxAttempts,
    cryptoProvider
  });

  if (!claimed) {
    return { dispatched: false, reason: "no_due_event" };
  }

  const eventId = claimed.event_id;
  const attemptCount = claimed.attempt_count;

  try {
    await publish({
      eventId,
      taskId: claimed.task_id,
      idempotencyKey: claimed.dedupe_key,
      eventType: claimed.event_type,
      payloadJson: claimed.payload_json
    });
  } catch {
    let settledAt;
    let nextAttemptAt;
    try {
      settledAt = validTimestamp(clock(), "clock result");
      nextAttemptAt = validTimestamp(
        await retryAt({ attemptCount, eventId, now: settledAt }),
        "retryAt result"
      );
      const retryDelayMs = Date.parse(nextAttemptAt) - Date.parse(settledAt);
      if (!Number.isSafeInteger(retryDelayMs) ||
          retryDelayMs < 1000 || retryDelayMs > MAX_RETRY_DELAY_MS) {
        throw new Error("retryAt result is outside the supported retry window.");
      }
    } catch {
      // Keep the claim fenced until expiry rather than releasing work without
      // a valid current time and retry policy.
      return {
        dispatched: false,
        reason: "retry_policy_unavailable",
        eventId,
        attemptCount
      };
    }

    const released = await releaseAgentTaskOutboxForRetry({
      db,
      eventId,
      leaseToken: claimed.lease_token,
      now: settledAt,
      retryAt: nextAttemptAt,
      maxAttempts,
      cryptoProvider
    });

    return {
      dispatched: false,
      reason: released ? (attemptCount >= maxAttempts ? "dead_lettered" : "retry_scheduled") : "lease_lost",
      eventId,
      attemptCount
    };
  }

  // Use the time after transport completion, not the claim timestamp. A slow
  // publish must not let an expired lease acknowledge or overwrite newer work.
  const acknowledgedAt = validTimestamp(clock(), "clock result");
  const acknowledged = await markAgentTaskOutboxDelivered({
    db,
    eventId,
    leaseToken: claimed.lease_token,
    now: acknowledgedAt
  });

  return {
    dispatched: true,
    acknowledged,
    reason: acknowledged ? "delivered" : "published_ack_lost",
    eventId,
    attemptCount
  };
}
