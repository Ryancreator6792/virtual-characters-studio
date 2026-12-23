import { consumeAgentTaskQueueMessage } from "./agent-task-queue-consumer.js";
import {
  loadTrustedAgentTaskDispatch,
  reserveAgentTaskQueueInbox,
  renewAgentTaskQueueInbox,
  completeAgentTaskQueueInbox
} from "./agent-task-queue-inbox-store.js";
import { processAgentTaskQueueBatch } from "./agent-task-queue-runtime.js";

/**
 * Composes the validated Queue consumer with the persistent D1 inbox and
 * trusted dispatch lookup. Task execution remains an explicit trusted
 * server-side dependency so this module cannot expand execution authority.
 *
 * No Queue binding, Worker entrypoint, or network transport is configured here.
 */
export function createAgentTaskQueueBatchHandler({
  db,
  executeTask,
  now = () => new Date().toISOString(),
  inboxLeaseMs = 60000,
  retryDelaySeconds = 30,
  stores = {}
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
  if (typeof executeTask !== "function") {
    throw new Error("A trusted server-side executeTask function is required.");
  }
  if (typeof now !== "function") {
    throw new Error("A trusted clock function is required.");
  }

  const loadTrustedDispatch = stores.loadTrustedDispatch ||
    (identity => loadTrustedAgentTaskDispatch({ db, ...identity }));
  const reserveInbox = stores.reserveInbox ||
    (identity => reserveAgentTaskQueueInbox({ db, ...identity }));
  const renewInbox = stores.renewInbox ||
    (identity => renewAgentTaskQueueInbox({ db, ...identity }));
  const completeInbox = stores.completeInbox ||
    (identity => completeAgentTaskQueueInbox({ db, ...identity }));

  for (const [name, dependency] of Object.entries({
    loadTrustedDispatch, reserveInbox, renewInbox, completeInbox
  })) {
    if (typeof dependency !== "function") {
      throw new Error(name + " must be a trusted function.");
    }
  }

  const consumeMessage = message => consumeAgentTaskQueueMessage({
    message,
    loadTrustedDispatch,
    reserveInbox,
    renewInbox,
    completeInbox,
    executeTask,
    now,
    inboxLeaseMs
  });

  return batch => processAgentTaskQueueBatch({
    batch,
    consumeMessage,
    retryDelaySeconds
  });
}
