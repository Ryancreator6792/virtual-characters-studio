export const DURABLE_TASK_RESUME_POLICY_VERSION = "1.0.0";

// Explicit entries are intentional. Expanding the durable executor allowlist
// never implicitly grants restart eligibility to a new task type.
export const DURABLE_TASK_RESUME_POLICIES = Object.freeze({
  system_health_check: Object.freeze({
    restartSafeWithoutCheckpoint: true,
    checkpointResumeEnabled: false
  }),
  agent_registry_snapshot: Object.freeze({
    restartSafeWithoutCheckpoint: true,
    checkpointResumeEnabled: false
  }),
  task_queue_summary: Object.freeze({
    restartSafeWithoutCheckpoint: true,
    checkpointResumeEnabled: false
  })
});
