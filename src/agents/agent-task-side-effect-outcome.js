import { listAgentTaskEffects } from "./agent-task-effect-journal-store.js";

const SAFE_PRE_DISPATCH_STATES = new Set(["prepared"]);
const SAFE_CONFIRMED_STATES = new Set(["not_applied", "reconciled_not_applied"]);
const APPLIED_STATES = new Set(["applied", "reconciled_applied"]);
const AMBIGUOUS_STATES = new Set(["dispatching", "unknown"]);

export function deriveSideEffectOutcomeFromEffects(effects) {
  if (!Array.isArray(effects)) {
    throw new Error("effects must be an array.");
  }
  if (effects.length === 0) return "none";

  for (const effect of effects) {
    if (!effect || typeof effect.state !== "string") {
      throw new Error("Every effect must include a valid state.");
    }
    if (
      !SAFE_PRE_DISPATCH_STATES.has(effect.state) &&
      !SAFE_CONFIRMED_STATES.has(effect.state) &&
      !APPLIED_STATES.has(effect.state) &&
      !AMBIGUOUS_STATES.has(effect.state)
    ) {
      throw new Error("Effect journal contains an unsupported state.");
    }
  }

  // An unresolved dispatch always wins: one operation may have reached a
  // provider even when other operations are known safe.
  if (effects.some(effect => AMBIGUOUS_STATES.has(effect.state))) {
    return "unknown";
  }

  if (effects.some(effect => APPLIED_STATES.has(effect.state))) {
    return "applied";
  }

  if (effects.some(effect => SAFE_CONFIRMED_STATES.has(effect.state))) {
    return "not_applied";
  }

  // Prepared is durable intent only; by contract no external call is allowed.
  return "not_started";
}

export async function getAgentTaskSideEffectOutcome({ db, taskId } = {}) {
  const effects = await listAgentTaskEffects({ db, taskId });
  return {
    outcome: deriveSideEffectOutcomeFromEffects(effects),
    effectCount: effects.length,
    unresolvedEffectCount: effects.filter(effect =>
      AMBIGUOUS_STATES.has(effect.state)
    ).length
  };
}
