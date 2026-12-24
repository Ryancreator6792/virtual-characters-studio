// The durable execution surface starts with read-only System Observer tasks.
// Expanding this allowlist requires a separate reviewed change and tests.
export const DURABLE_AGENT_TASK_ALLOWLIST = Object.freeze({
  system_health_check: "system_observer",
  agent_registry_snapshot: "system_observer",
  task_queue_summary: "system_observer"
});
