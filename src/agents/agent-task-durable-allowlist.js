// Durable execution is limited to read-only Observer tasks and deterministic
// Scriptwriter drafts. Provider-backed generation and publishing remain excluded.
export const DURABLE_AGENT_TASK_ALLOWLIST = Object.freeze({
  system_health_check: "system_observer",
  agent_registry_snapshot: "system_observer",
  task_queue_summary: "system_observer",
  episode_outline_draft: "scriptwriter",
  episode_screenplay_template_draft: "scriptwriter"
});
