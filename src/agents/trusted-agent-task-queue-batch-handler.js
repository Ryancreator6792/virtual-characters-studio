import {
  createAgentTaskQueueBatchHandler
} from "./agent-task-queue-batch-handler.js";

import {
  createTrustedDurableQueueTaskExecutor
} from "./agent-task-runner.js";

/**
 * Composes the fixed, allowlisted durable executor with the validated Queue
 * batch consumer. Execution authority is created internally and cannot be
 * supplied or replaced by callers of this factory.
 *
 * This factory only constructs a handler. It does not bind a Queue, register a
 * Worker entrypoint, access D1, or process messages until the returned handler
 * is explicitly invoked by a future trusted server-side integration.
 */
export function createTrustedAgentTaskQueueBatchHandler({
  db,
  env,
  clock = () => new Date().toISOString(),
  now = () => new Date().toISOString(),
  inboxLeaseMs = 60000,
  retryDelaySeconds = 30
} = {}) {
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db,
    env,
    clock
  });

  return createAgentTaskQueueBatchHandler({
    db,
    executeTask,
    now,
    inboxLeaseMs,
    retryDelaySeconds
  });
}
