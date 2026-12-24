import { DURABLE_AGENT_TASK_ALLOWLIST } from "./agent-task-durable-allowlist.js";

export const DURABLE_TASK_RESUME_POLICY_VERSION = "1.0.0";

// The currently allowlisted durable handlers are read-only observer operations.
// They may restart from the beginning only when no checkpoint exists.
// Checkpoint continuation remains disabled until a versioned stage contract is added.
export const DURABLE_TASK_RESUME_POLICIES = Object.freeze(
  Object.fromEntries(
    Object.keys(DURABLE_AGENT_TASK_ALLOWLIST).map(taskType => [
      taskType,
      Object.freeze({
        restartSafeWithoutCheckpoint: true,
        checkpointResumeEnabled: false
      })
    ])
  )
);
