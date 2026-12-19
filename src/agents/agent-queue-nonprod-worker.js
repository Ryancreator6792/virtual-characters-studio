import { createTrustedDurableQueueWorkerEventHandler } from "./trusted-durable-queue-worker-event-handler.js";

/**
 * Dedicated Nonprod Queue consumer entrypoint.
 * This file is selected only by the dedicated Nonprod Wrangler config.
 * Deploying it is a separate approved operation because deployment activates
 * Queue consumption. It is not imported by the public VCS Worker.
 */
export default {
  async queue(batch, env) {
    const handleQueueBatch = createTrustedDurableQueueWorkerEventHandler({ env });
    return handleQueueBatch(batch);
  }
};
