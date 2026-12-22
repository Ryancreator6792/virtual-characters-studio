import { validateAgentTaskDispatchEnvelope } from "./agent-task-queue-message-contract.js";

/**
 * Adapts the durable outbox transport contract to a Cloudflare Queue producer.
 * The outbox dispatcher remains responsible for leases, retries and fenced ack.
 */
export function createCloudflareAgentQueueOutboxPublisher({ queue } = {}) {
  if (!queue || typeof queue.send !== "function") {
    throw new Error("A trusted Cloudflare Queue producer binding is required.");
  }

  return async function publishAgentTaskOutboxEnvelope(envelope) {
    const validation = validateAgentTaskDispatchEnvelope(envelope);
    if (!validation.valid) {
      throw new Error("Refusing to publish an invalid agent task envelope.");
    }
    await queue.send(envelope);
  };
}
