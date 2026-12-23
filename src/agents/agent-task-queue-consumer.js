import { validateAgentTaskDispatchEnvelope } from "./agent-task-queue-message-contract.js";

const TERMINAL_TASK_STATUSES = new Set(["completed", "failed"]);
const TERMINAL_EXECUTION_REASONS = new Set([
  "durable_executor_task_not_allowlisted",
  "durable_executor_handler_unavailable",
  "agent_mismatch",
  "owner_approval_required",
  "unsupported_task_type",
  "agent_unavailable",
  "capability_not_available",
  "tool_not_allowed",
  "permission_not_granted"
]);

function requireFunction(value, name) {
  if (typeof value !== "function") throw new Error(name + " must be a trusted function.");
}

export async function consumeAgentTaskQueueMessage({
  message, loadTrustedDispatch, reserveInbox, renewInbox, completeInbox, executeTask,
  now = () => new Date().toISOString(), inboxLeaseMs = 60000,
  inboxHeartbeatIntervalMs = Math.max(250, Math.floor(inboxLeaseMs / 3))
} = {}) {
  const validated = validateAgentTaskDispatchEnvelope(message);
  if (!validated.valid) return { acknowledged: true, processed: false, reason: validated.reason };

  requireFunction(loadTrustedDispatch, "loadTrustedDispatch");
  requireFunction(reserveInbox, "reserveInbox");
  requireFunction(renewInbox, "renewInbox");
  requireFunction(completeInbox, "completeInbox");
  requireFunction(executeTask, "executeTask");
  if (!Number.isSafeInteger(inboxLeaseMs) || inboxLeaseMs < 1000 || inboxLeaseMs > 900000) {
    throw new Error("inboxLeaseMs must be between 1000 and 900000.");
  }
  if (!Number.isSafeInteger(inboxHeartbeatIntervalMs) || inboxHeartbeatIntervalMs < 50 || inboxHeartbeatIntervalMs >= inboxLeaseMs) {
    throw new Error("inboxHeartbeatIntervalMs must be at least 50 and shorter than inboxLeaseMs.");
  }

  const envelope = validated.message;
  const trusted = await loadTrustedDispatch({
    eventId: envelope.eventId, taskId: envelope.taskId,
    idempotencyKey: envelope.idempotencyKey, eventType: envelope.eventType
  });
  if (!trusted || trusted.taskId !== envelope.taskId ||
      typeof trusted.agentId !== "string" || !trusted.agentId.trim()) {
    return { acknowledged: true, processed: false, reason: "untrusted_dispatch_reference" };
  }

  const reservation = await reserveInbox({
    eventId: envelope.eventId, taskId: envelope.taskId,
    idempotencyKey: envelope.idempotencyKey, now: now(), leaseMs: inboxLeaseMs
  });
  if (reservation?.processed === true) {
    return { acknowledged: true, processed: true, duplicate: true, reason: "already_processed" };
  }
  if (!reservation?.reserved || typeof reservation.leaseToken !== "string") {
    return { acknowledged: false, processed: false, reason: reservation?.reason || "inbox_busy" };
  }

  let inboxLeaseLost = false;
  let heartbeatPending = null;
  const executionController = new AbortController();
  const heartbeatTimer = setInterval(() => {
    if (inboxLeaseLost || heartbeatPending) return;
    heartbeatPending = (async () => {
    try {
      const renewed = await renewInbox({
        eventId: envelope.eventId, taskId: envelope.taskId,
        idempotencyKey: envelope.idempotencyKey,
        leaseToken: reservation.leaseToken, now: now(), leaseMs: inboxLeaseMs
      });
      if (renewed !== true) {
        inboxLeaseLost = true;
        executionController.abort();
      }
    } catch {
      inboxLeaseLost = true;
      executionController.abort();
    } finally {
      heartbeatPending = null;
    }
    })();
  }, inboxHeartbeatIntervalMs);

  let execution;
  let executionFailed = false;
  try {
    execution = await executeTask({
      taskId: envelope.taskId,
      agentId: trusted.agentId,
      signal: executionController.signal
    });
  } catch {
    executionFailed = true;
  } finally {
    clearInterval(heartbeatTimer);
    if (heartbeatPending) await heartbeatPending;
  }
  if (inboxLeaseLost) {
    return { acknowledged: false, processed: false, reason: "inbox_lease_lost" };
  }
  if (executionFailed) {
    return { acknowledged: false, processed: false, reason: "execution_outcome_unknown" };
  }

  const terminal = execution?.executed === true ||
    TERMINAL_TASK_STATUSES.has(execution?.task?.status) ||
    TERMINAL_EXECUTION_REASONS.has(execution?.reason);
  if (!terminal) {
    return { acknowledged: false, processed: false, reason: execution?.reason || "execution_not_terminal" };
  }

  const completed = await completeInbox({
    eventId: envelope.eventId, taskId: envelope.taskId,
    idempotencyKey: envelope.idempotencyKey, leaseToken: reservation.leaseToken,
    outcome: execution?.reason || (execution?.executed ? "executed" : "terminal_rejection"),
    now: now()
  });
  if (completed !== true) return { acknowledged: false, processed: false, reason: "inbox_lease_lost" };

  return {
    acknowledged: true, processed: true, executed: execution?.executed === true,
    reason: execution?.reason || (execution?.executed ? "executed" : "terminal_rejection")
  };
}
