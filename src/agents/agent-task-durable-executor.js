import {
  claimAgentTaskWithLease,
  heartbeatAgentTaskLease,
  checkpointAgentTaskLease,
  completeAgentTaskWithLease,
  failAgentTaskWithLease
} from "./agent-task-lease-store.js";

import {
  authorizeAgentTaskExecution
} from "./agent-task-runtime-authorization.js";

import {
  DURABLE_AGENT_TASK_ALLOWLIST
} from "./agent-task-durable-allowlist.js";

import {
  planAtomicAgentTaskFanOut
} from "./agent-task-fanout-planner.js";

import {
  commitAtomicAgentTaskFanOut
} from "./agent-task-atomic-fanout-store.js";

import {
  validateEpisodeScreenplay
} from "./scriptwriter-screenplay-validator.js";

import {
  prepareAgentTaskEffect,
  transitionAgentTaskEffect,
  listAgentTaskEffects
} from "./agent-task-effect-journal-store.js";

function positiveTaskId(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error("taskId must be a positive integer.");
  }
  return value;
}

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(field + " is required.");
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(field + " exceeds the maximum length.");
  }
  return normalized;
}

function withoutLeaseMetadata(task) {
  if (!task) return null;
  const {
    leaseGeneration,
    leaseExpiresAt,
    heartbeatAt,
    checkpoint,
    ...safeTask
  } = task;
  return safeTask;
}

function readResumeContext(task) {
  const stageKey = task?.stageKey ?? null;
  const stageVersion = task?.stageVersion ?? null;
  const checkpoint = task?.checkpoint ?? null;

  if (stageKey === null && stageVersion === null && checkpoint === null) {
    return { stageKey: null, stageVersion: null, checkpoint: null };
  }

  if (
    typeof stageKey !== "string" || !stageKey.trim() || stageKey.length > 128 ||
    typeof stageVersion !== "string" || !stageVersion.trim() || stageVersion.length > 64 ||
    !checkpoint || typeof checkpoint !== "object" || Array.isArray(checkpoint)
  ) {
    throw new Error("Stored durable checkpoint metadata is inconsistent.");
  }

  let serialized;
  try { serialized = JSON.stringify(checkpoint); } catch {
    throw new Error("Stored durable checkpoint is not valid JSON.");
  }
  if (typeof serialized !== "string" || serialized.length > 16000) {
    throw new Error("Stored durable checkpoint exceeds the supported size.");
  }

  return { stageKey, stageVersion, checkpoint };
}

function validLease(lease) {
  return Boolean(
    lease &&
    typeof lease.token === "string" &&
    lease.token.length >= 16 &&
    Number.isSafeInteger(lease.generation) &&
    lease.generation >= 1
  );
}

function createOutlineScreenplayFanOutCapability({ db, task, leaseIdentity, clock }) {
  let committed = false;

  return async ({ outline } = {}) => {
    if (committed) {
      return { committed: true, childCount: 1, reused: true };
    }
    if (
      task?.taskType !== "episode_outline_draft" ||
      task?.agentId !== "scriptwriter" ||
      !outline ||
      typeof outline !== "object" ||
      Array.isArray(outline) ||
      outline.documentType !== "episode_outline" ||
      outline.schemaVersion !== "1.1.0"
    ) {
      throw new Error("A valid Scriptwriter outline is required for durable screenplay fan-out.");
    }

    const plan = await planAtomicAgentTaskFanOut({
      parentTask: task,
      creatorAgentId: "production_manager",
      leaseToken: leaseIdentity.leaseToken,
      leaseGeneration: leaseIdentity.leaseGeneration,
      stageKey: "outline-screenplay",
      stageVersion: "1",
      contractVersion: "1",
      children: [{
        agentId: "scriptwriter",
        taskType: "episode_screenplay_template_draft",
        inputData: { outline },
        priority: task.priority
      }]
    });

    const result = await commitAtomicAgentTaskFanOut({
      db,
      plan,
      now: clock()
    });
    if (result?.committed !== true || !Array.isArray(result.children) || result.children.length !== 1) {
      throw new Error("Durable Scriptwriter screenplay fan-out did not commit exactly one child.");
    }
    committed = true;
    return { committed: true, childCount: 1 };
  };
}

function createScreenplayShotPlanFanOutCapability({ db, task, leaseIdentity, clock }) {
  let committed = false;

  return async ({ screenplay } = {}) => {
    if (committed) {
      return { committed: true, childCount: 1, reused: true };
    }
    if (
      task?.taskType !== "episode_screenplay_template_draft" ||
      task?.agentId !== "scriptwriter" ||
      !validateEpisodeScreenplay(screenplay).valid
    ) {
      throw new Error("A valid deterministic Scriptwriter screenplay is required for durable shot-plan fan-out.");
    }

    const plan = await planAtomicAgentTaskFanOut({
      parentTask: task,
      creatorAgentId: "production_manager",
      leaseToken: leaseIdentity.leaseToken,
      leaseGeneration: leaseIdentity.leaseGeneration,
      stageKey: "screenplay-shot-plan",
      stageVersion: "1",
      contractVersion: "1",
      children: [{
        agentId: "production_manager",
        taskType: "episode_shot_plan_create",
        inputData: { sourceScreenplayTaskId: task.id },
        priority: task.priority
      }]
    });

    const result = await commitAtomicAgentTaskFanOut({
      db,
      plan,
      now: clock()
    });
    if (result?.committed !== true || !Array.isArray(result.children) || result.children.length !== 1) {
      throw new Error("Durable screenplay shot-plan fan-out did not commit exactly one child.");
    }
    committed = true;
    return { committed: true, childCount: 1 };
  };
}


function createShotPlanVisualPackFanOutCapability({ db, task, leaseIdentity, clock }) {
  let committed = false;

  return async ({ shotPlan } = {}) => {
    if (committed) {
      return { committed: true, childCount: 1, reused: true };
    }

    const sourceScreenplayTaskId = Number(task?.inputData?.sourceScreenplayTaskId);
    if (
      task?.taskType !== "episode_shot_plan_create" ||
      task?.agentId !== "production_manager" ||
      !Number.isSafeInteger(sourceScreenplayTaskId) ||
      sourceScreenplayTaskId < 1 ||
      !shotPlan ||
      typeof shotPlan !== "object" ||
      Array.isArray(shotPlan) ||
      shotPlan.documentType !== "episode_shot_plan" ||
      shotPlan.schemaVersion !== "1.0.0" ||
      !Array.isArray(shotPlan.scenes) ||
      shotPlan.scenes.length < 1
    ) {
      throw new Error("A valid deterministic Production Manager shot plan is required for visual-pack fan-out.");
    }

    const plan = await planAtomicAgentTaskFanOut({
      parentTask: task,
      creatorAgentId: "production_manager",
      leaseToken: leaseIdentity.leaseToken,
      leaseGeneration: leaseIdentity.leaseGeneration,
      stageKey: "shot-plan-visual-pack",
      stageVersion: "1",
      contractVersion: "1",
      children: [{
        agentId: "visual_director",
        taskType: "episode_visual_pack_create",
        inputData: { sourceShotPlanTaskId: task.id },
        priority: task.priority
      }]
    });

    const result = await commitAtomicAgentTaskFanOut({
      db,
      plan,
      now: clock()
    });
    if (result?.committed !== true || !Array.isArray(result.children) || result.children.length !== 1) {
      throw new Error("Durable shot-plan visual-pack fan-out did not commit exactly one child.");
    }
    committed = true;
    return { committed: true, childCount: 1 };
  };
}


function createVisualPackExecutionPlanFanOutCapability({ db, task, leaseIdentity, clock }) {
  let committed = false;
  return async ({ visualPack } = {}) => {
    if (committed) return { committed: true, childCount: 1, reused: true };
    if (
      task?.taskType !== "episode_visual_pack_create" || task?.agentId !== "visual_director" ||
      !visualPack || typeof visualPack !== "object" || Array.isArray(visualPack) ||
      visualPack.documentType !== "episode_visual_production_pack" || visualPack.schemaVersion !== "1.0.0" ||
      visualPack.generationMode !== "deterministic_transform" || !visualPack.productionSafety ||
      visualPack.productionSafety.mediaGenerationEnabled !== false ||
      visualPack.productionSafety.externalAiCallsEnabled !== false ||
      visualPack.productionSafety.paidGenerationEnabled !== false ||
      visualPack.productionSafety.publishingEnabled !== false ||
      visualPack.productionSafety.requiresHumanReview !== true ||
      visualPack.productionSafety.ownerApprovalRequiredForPaidGeneration !== true ||
      !Array.isArray(visualPack.assets) || visualPack.assets.length < 1
    ) {
      throw new Error("A valid deterministic Visual Director production pack is required for execution-plan fan-out.");
    }
    const plan = await planAtomicAgentTaskFanOut({
      parentTask: task, creatorAgentId: "production_manager",
      leaseToken: leaseIdentity.leaseToken, leaseGeneration: leaseIdentity.leaseGeneration,
      stageKey: "visual-pack-execution-plan", stageVersion: "1", contractVersion: "1",
      children: [{ agentId: "visual_director", taskType: "episode_visual_execution_plan_create",
        inputData: { sourceVisualPackTaskId: task.id }, priority: task.priority }]
    });
    const result = await commitAtomicAgentTaskFanOut({ db, plan, now: clock() });
    if (result?.committed !== true || !Array.isArray(result.children) || result.children.length !== 1) {
      throw new Error("Durable visual-pack execution-plan fan-out did not commit exactly one child.");
    }
    committed = true;
    return { committed: true, childCount: 1 };
  };
}

function createEffectJournalContext({ db, leaseIdentity, clock }) {
  const transition = (effectId, expectedState, nextState, extra = {}) =>
    transitionAgentTaskEffect({
      db,
      taskId: leaseIdentity.taskId,
      effectId,
      leaseToken: leaseIdentity.leaseToken,
      leaseGeneration: leaseIdentity.leaseGeneration,
      expectedState,
      nextState,
      ...extra,
      now: clock()
    });

  return Object.freeze({
    prepare: ({
      operationKey, operationType, requestFingerprint,
      provider = null, correlationId = null
    } = {}) => prepareAgentTaskEffect({
      db,
      taskId: leaseIdentity.taskId,
      operationKey,
      operationType,
      requestFingerprint,
      attemptGeneration: leaseIdentity.leaseGeneration,
      leaseToken: leaseIdentity.leaseToken,
      provider,
      correlationId,
      now: clock()
    }),
    beginDispatch: ({ effectId } = {}) =>
      transition(effectId, "prepared", "dispatching"),
    markApplied: ({ effectId, providerOperationId = null } = {}) =>
      transition(effectId, "dispatching", "applied", { providerOperationId }),
    markNotApplied: ({ effectId, errorClass = null } = {}) =>
      transition(effectId, "dispatching", "not_applied", { errorClass }),
    markUnknown: ({ effectId, errorClass = "outcome_unknown" } = {}) =>
      transition(effectId, "dispatching", "unknown", { errorClass })
  });
}

/**
 * Runs one explicitly allowlisted task under a durable, fenced D1 lease.
 *
 * This module is deliberately not connected to a public HTTP route or a Queue
 * producer. The caller supplies a trusted server-side task loader and handler
 * registry. Lease credentials remain inside closures and are never passed to handlers.
 */
export async function runAllowlistedDurableAgentTask({
  db,
  taskId,
  agentId,
  loadTask,
  handlers,
  env,
  now = Date.now(),
  clock = () => Date.now(),
  leaseDurationMs = 60000,
  heartbeatIntervalMs = Math.max(250, Math.floor(leaseDurationMs / 3)),
  signal: externalSignal
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
  const id = positiveTaskId(taskId);
  const safeAgentId = requiredText(agentId, "agentId");
  if (typeof loadTask !== "function") {
    throw new Error("A trusted server-side loadTask function is required.");
  }
  if (!handlers || typeof handlers !== "object" || Array.isArray(handlers)) {
    throw new Error("A server-side handler registry is required.");
  }

  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1000 || leaseDurationMs > 900000) {
    throw new Error("leaseDurationMs must be between 1000 and 900000.");
  }

  if (!Number.isSafeInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 10 || heartbeatIntervalMs >= leaseDurationMs) {
    throw new Error("heartbeatIntervalMs must be at least 10 and shorter than leaseDurationMs.");
  }

  const existingTask = await loadTask({ db, taskId: id });
  if (!existingTask) {
    return { executed: false, reason: "task_not_found", task: null };
  }
  if (existingTask.status !== "queued") {
    return { executed: false, reason: "task_not_queued", task: existingTask };
  }
  if (existingTask.agentId !== safeAgentId) {
    return { executed: false, reason: "agent_mismatch", task: existingTask };
  }

  const allowedAgentId = DURABLE_AGENT_TASK_ALLOWLIST[existingTask.taskType];
  if (!allowedAgentId || allowedAgentId !== safeAgentId) {
    return { executed: false, reason: "durable_executor_task_not_allowlisted", task: existingTask };
  }

  const handler = handlers[existingTask.taskType];
  if (typeof handler !== "function") {
    return { executed: false, reason: "durable_executor_handler_unavailable", task: existingTask };
  }

  const authorization = authorizeAgentTaskExecution({
    taskType: existingTask.taskType,
    agentId: safeAgentId
  });
  if (!authorization.allowed) {
    return {
      executed: false,
      reason: authorization.reason,
      authorization,
      task: existingTask
    };
  }

  const claim = await claimAgentTaskWithLease({
    db,
    taskId: id,
    agentId: safeAgentId,
    now,
    leaseDurationMs
  });
  if (!claim.claimed) {
    return { executed: false, reason: "task_not_claimable", task: withoutLeaseMetadata(claim.task) };
  }
  if (!validLease(claim.lease)) {
    // Fail closed. Never fall back to the legacy, unfenced completion path.
    return { executed: false, reason: "durable_lease_identity_unavailable", taskId: id };
  }

  const leaseIdentity = {
    taskId: id,
    agentId: safeAgentId,
    leaseToken: claim.lease.token,
    leaseGeneration: claim.lease.generation
  };

  if (
    claim.task?.taskType !== existingTask.taskType ||
    claim.task?.agentId !== safeAgentId ||
    claim.task?.status !== "processing"
  ) {
    try {
      await failAgentTaskWithLease({
        db,
        ...leaseIdentity,
        errorMessage: "Claimed task identity changed; reconciliation is required.",
        recoveryState: "awaiting_reconciliation",
        now: clock()
      });
      return { executed: false, reason: "claimed_task_contract_mismatch", taskId: id };
    } catch {
      return { executed: false, reason: "durable_lease_lost", taskId: id };
    }
  }

  let resume;
  try {
    resume = readResumeContext(claim.task);
  } catch {
    try {
      await failAgentTaskWithLease({
        db,
        ...leaseIdentity,
        errorMessage: "Stored durable checkpoint metadata is invalid; reconciliation is required.",
        recoveryState: "awaiting_reconciliation",
        now: clock()
      });
      return { executed: false, reason: "durable_checkpoint_invalid_requires_reconciliation", taskId: id };
    } catch {
      return { executed: false, reason: "durable_lease_lost", taskId: id };
    }
  }

  let leaseLost = false;
  let heartbeatPending = null;
  const heartbeatController = new AbortController();
  const abortFromCaller = () => heartbeatController.abort();
  if (externalSignal?.aborted) {
    heartbeatController.abort();
  } else if (externalSignal && typeof externalSignal.addEventListener === "function") {
    externalSignal.addEventListener("abort", abortFromCaller, { once: true });
  }
  const loseLease = () => {
    leaseLost = true;
    if (!heartbeatController.signal.aborted) heartbeatController.abort();
  };
  const renewLease = async () => {
    if (leaseLost || heartbeatController.signal.aborted) {
      return { renewed: false };
    }
    if (heartbeatPending) return heartbeatPending;

    const pending = (async () => {
      try {
        const result = await heartbeatAgentTaskLease({
          db,
          ...leaseIdentity,
          now: clock(),
          leaseDurationMs
        });
        if (result?.renewed !== true) loseLease();
        return result;
      } catch (error) {
        loseLease();
        throw error;
      }
    })();
    heartbeatPending = pending;
    try {
      return await pending;
    } finally {
      if (heartbeatPending === pending) heartbeatPending = null;
    }
  };
  const heartbeatTimer = setInterval(() => {
    void renewLease().catch(() => {});
  }, heartbeatIntervalMs);

  const context = {
    db,
    env,
    task: withoutLeaseMetadata(claim.task),
    resume,
    signal: heartbeatController.signal,
    // Effect transitions are fenced by this execution lease. Reconciliation
    // transitions are intentionally not exposed to task handlers.
    effects: createEffectJournalContext({ db, leaseIdentity, clock }),
    // Manual and timer-driven renewals share one fenced path. Any lost lease
    // aborts the handler immediately and prevents completion.
    heartbeat: renewLease,
    checkpoint: async ({ stageKey, stageVersion = "1", checkpoint } = {}) =>
      checkpointAgentTaskLease({
        db,
        ...leaseIdentity,
        stageKey,
        stageVersion,
        checkpoint,
        now: clock()
      }),
    ...(existingTask.taskType === "episode_outline_draft"
      ? {
          enqueueScreenplayFromOutline: createOutlineScreenplayFanOutCapability({
            db,
            task: withoutLeaseMetadata(claim.task),
            leaseIdentity,
            clock
          })
        }
      : {}),
    ...(existingTask.taskType === "episode_screenplay_template_draft"
      ? {
          enqueueShotPlanFromScreenplay: createScreenplayShotPlanFanOutCapability({
            db,
            task: withoutLeaseMetadata(claim.task),
            leaseIdentity,
            clock
          })
        }
      : {}),
    ...(existingTask.taskType === "episode_shot_plan_create"
      ? {
          enqueueVisualPackFromShotPlan: createShotPlanVisualPackFanOutCapability({
            db,
            task: withoutLeaseMetadata(claim.task),
            leaseIdentity,
            clock
          })
        }
      : {}),
    ...(existingTask.taskType === "episode_visual_pack_create"
      ? {
          enqueueVisualExecutionPlanFromPack: createVisualPackExecutionPlanFanOutCapability({
            db,
            task: withoutLeaseMetadata(claim.task),
            leaseIdentity,
            clock
          })
        }
      : {})
  };

  let failureStage = "handler";
  try {
    if (heartbeatController.signal.aborted) {
      throw new Error("Durable task execution was aborted before handler invocation.");
    }
    const outputData = await handler(context);
    clearInterval(heartbeatTimer);
    if (heartbeatPending) await heartbeatPending;
    if (leaseLost || heartbeatController.signal.aborted) {
      throw new Error("Durable task execution was aborted or its lease was lost.");
    }
    failureStage = "completion";
    const completed = await completeAgentTaskWithLease({
      db,
      ...leaseIdentity,
      outputData,
      now: clock()
    });
    return { executed: true, task: withoutLeaseMetadata(completed.task) };
  } catch (error) {
    // Emit only bounded diagnostic metadata. Never log task input/output,
    // provider payloads, lease tokens, or raw exception messages.
    console.error("[vcs-durable-executor] task_failed", {
      taskId: id,
      agentId: safeAgentId,
      taskType: existingTask.taskType,
      failureStage,
      errorName: error instanceof Error && error.name
        ? error.name.slice(0, 64)
        : "UnknownError"
    });
    try {
      // A dispatch intent without an authoritative terminal provider result is
      // ambiguous. Normalize it before quarantining the task; if lease fencing
      // has already been lost, leave the journal untouched for recovery.
      const effects = await listAgentTaskEffects({ db, taskId: id });
      for (const effect of effects) {
        if (effect.state === "dispatching") {
          await transitionAgentTaskEffect({
            db,
            taskId: id,
            effectId: effect.id,
            leaseToken: leaseIdentity.leaseToken,
            leaseGeneration: leaseIdentity.leaseGeneration,
            expectedState: "dispatching",
            nextState: "unknown",
            errorClass: "executor_interrupted",
            now: clock()
          });
        }
      }
    } catch {
      // Failure to normalize cannot make an ambiguous effect retryable.
    }
    try {
      // Unknown execution outcomes are quarantined for reconciliation.
      // This first slice deliberately does not schedule automatic retries.
      const failed = await failAgentTaskWithLease({
        db,
        ...leaseIdentity,
        errorMessage: "Durable task execution failed; reconciliation is required.",
        recoveryState: "awaiting_reconciliation",
        now: clock()
      });
      return {
        executed: false,
        failed: true,
        reason: "task_requires_reconciliation",
        failureStage,
        task: withoutLeaseMetadata(failed.task)
      };
    } catch {
      // A stale/expired executor must never write through the legacy store.
      return { executed: false, failed: true, reason: "durable_lease_lost", taskId: id };
    }
  } finally {
    clearInterval(heartbeatTimer);
    if (externalSignal && typeof externalSignal.removeEventListener === "function") {
      externalSignal.removeEventListener("abort", abortFromCaller);
    }
  }
}

export function getDurableExecutorAllowlist() {
  return Object.entries(DURABLE_AGENT_TASK_ALLOWLIST).map(([taskType, agentId]) => ({
    taskType,
    agentId
  }));
}
