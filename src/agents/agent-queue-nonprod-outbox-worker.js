import { createNonprodAgentQueueOutboxDispatcher } from "./agent-queue-nonprod-outbox-dispatcher.js";

/**
 * Dedicated scheduled producer for the Nonprod Agent Queue.
 * It is separate from the public VCS Worker and only uses Nonprod bindings.
 */
export default {
  scheduled(_controller, env, ctx) {
    const dispatchDueOutboxBatch = createNonprodAgentQueueOutboxDispatcher({ env });
    ctx.waitUntil(dispatchDueOutboxBatch());
  }
};
