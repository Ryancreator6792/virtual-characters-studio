import {
  claimNextAgentTaskOutbox,
  markAgentTaskOutboxDelivered,
  releaseAgentTaskOutboxForRetry
} from "./agent-task-outbox-dispatch-store.js";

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
    let nextAttemptAt;
    try {
      nextAttemptAt = validTimestamp(
        await retryAt({ attemptCount, eventId, now: nowIso }),
        "retryAt result"
      );
    } catch {
      // Keep the claim fenced until expiry rather than releasing work without
      // a valid retry policy. The next dispatcher can reclaim it after expiry.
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
      now: nowIso,
      retryAt: nextAttemptAt,
      maxAttempts
    });

    return {
      dispatched: false,
      reason: released ? "retry_scheduled" : "lease_lost",
      eventId,
      attemptCount
    };
  }

  const acknowledged = await markAgentTaskOutboxDelivered({
    db,
    eventId,
    leaseToken: claimed.lease_token,
    now: nowIso
  });

  return {
    dispatched: true,
    acknowledged,
    reason: acknowledged ? "delivered" : "published_ack_lost",
    eventId,
    attemptCount
  };
}
