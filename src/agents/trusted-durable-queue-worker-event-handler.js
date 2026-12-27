import {
  createTrustedAgentTaskQueueBatchHandler
} from "./trusted-agent-task-queue-batch-handler.js";

import {
  runTrustedDurableTaskRecoveryPass
} from "./agent-task-runner.js";

import {
  validateAgentTaskDispatchEnvelope
} from "./agent-task-queue-message-contract.js";

import {
  loadTrustedAgentTaskDispatch
} from "./agent-task-queue-inbox-store.js";

/**
 * Creates the Worker-side Queue event adapter around the fixed trusted
 * executor composition.
 *
 * After a batch containing at least one valid dispatch envelope is processed,
 * the isolated Nonprod consumer runs one bounded durable recovery pass. The
 * recovery pass uses the same private Observer handler registry and executor
 * allowlist; callers cannot inject handlers or task loaders.
 *
 * Constructing the adapter validates configuration only. D1 is not queried
 * and no task is processed until the returned handler receives a Queue batch.
 */
export function createTrustedDurableQueueWorkerEventHandler({
  env,
  clock = () => new Date().toISOString(),
  now = () => new Date().toISOString(),
  inboxLeaseMs = 60000,
  retryDelaySeconds = 30,
  recoveryLimit = 10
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

  if (!Number.isSafeInteger(recoveryLimit) || recoveryLimit < 1 || recoveryLimit > 25) {
    throw new Error("recoveryLimit must be between 1 and 25.");
  }

  return async function handleQueueBatch(batch) {
    const result = await handleBatch(batch);
    let hasTrustedDispatch = false;
    if (Array.isArray(batch?.messages)) {
      for (const message of batch.messages) {
        const validation = validateAgentTaskDispatchEnvelope(message?.body);
        if (!validation.valid) continue;

        try {
          const dispatch = await loadTrustedAgentTaskDispatch({
            db: env.DB,
            ...validation.message
          });
          if (dispatch) {
            hasTrustedDispatch = true;
            break;
          }
        } catch {
          // A failed identity lookup cannot authorize a recovery scan.
        }
      }
    }

    if (!hasTrustedDispatch) {
      return result;
    }

    try {
      const recoveryNow = now();
      const recovery = await runTrustedDurableTaskRecoveryPass({
        db: env.DB,
        env,
        now: recoveryNow,
        limit: recoveryLimit,
        mode: "recover",
        clock: () => {
          const value = now();
          const date = value instanceof Date ? value : new Date(value);
          return date.getTime();
        }
      });

      if (recovery.candidateCount === 0) {
        return result;
      }

      return {
        ...result,
        recovery: {
          mode: recovery.mode,
          trigger: "nonprod_queue_event",
          runtimeActivation: "deployment_required",
          observedAt: recovery.observedAt,
          candidateCount: recovery.candidateCount,
          processed: recovery.coordination?.processed ?? 0,
          outcomes: (recovery.coordination?.results ?? []).map(item => ({
            taskId: item.taskId,
            agentId: item.agentId,
            action: item.action,
            reason: item.reason ?? item.recovery?.decision ?? null,
            retryScheduled: item.recovery?.retryScheduled === true
          }))
        }
      };
    } catch {
      // Queue delivery has already reached its durable inbox disposition.
      // Recovery is opportunistic and must not reverse or duplicate that result.
      // Emit only a stable reason; never log task or lease metadata.
      console.error("[vcs-durable-recovery] recovery_pass_failed");
      return result;
    }
  };
}
