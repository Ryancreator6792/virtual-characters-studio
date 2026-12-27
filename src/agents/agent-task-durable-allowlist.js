// Durable execution is limited to read-only Observer tasks and deterministic
// screenplay, shot-plan, and visual-pack transforms. Provider-backed generation,
// media generation, and publishing remain excluded.
export const DURABLE_AGENT_TASK_ALLOWLIST = Object.freeze({
  system_health_check: "system_observer",
  agent_registry_snapshot: "system_observer",
  task_queue_summary: "system_observer",
  episode_outline_draft: "scriptwriter",
  episode_screenplay_template_draft: "scriptwriter",
  episode_shot_plan_create: "production_manager",
  episode_visual_pack_create: "visual_director",
  episode_visual_execution_plan_create: "visual_director"
});
