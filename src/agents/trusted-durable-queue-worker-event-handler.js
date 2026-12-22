import {
  createTrustedAgentTaskQueueBatchHandler
} from "./trusted-agent-task-queue-batch-handler.js";

/**
 * Creates the Worker-side Queue event adapter around the fixed trusted
 * executor composition.
 *
 * The dedicated Nonprod Worker entrypoint explicitly invokes this adapter
 * from its queue(batch, env) event. The public VCS Worker remains separate;
 * only the dedicated Wrangler config declares the Nonprod Queue binding.
 *
 * Constructing the adapter validates configuration only. D1 is not queried
 * and no task is processed until the returned handler receives a Queue batch.
 */
export function createTrustedDurableQueueWorkerEventHandler({
  env,
  clock = () => new Date().toISOString(),
  now = () => new Date().toISOString(),
  inboxLeaseMs = 60000,
  retryDelaySeconds = 30
} = {}) {
  if (!env || !env.DB || typeof env.DB.prepare !== "function") {
    throw new Error("A valid Worker env.DB D1 binding is required.");
  }

  const handleBatch = createTrustedAgentTaskQueueBatchHandler({
    db: env.DB,
    env,
    clock,
    now,
    inboxLeaseMs,
    retryDelaySeconds
  });

  return async function handleQueueBatch(batch) {
    return handleBatch(batch);
  };
}
