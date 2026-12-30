import { createAgentOrchestrationPlan } from "./agent-orchestrator-core.js";
import { persistAgentOrchestrationPlan } from "./agent-orchestration-plan-store.js";

/**
 * Converts an engineering goal into a deterministic, policy-bounded plan
 * and persists the exact plan snapshot before returning it.
 *
 * This intake path does not assign work dynamically, dispatch messages,
 * execute agents, call model providers, or activate any runtime.
 */
export async function createAndPersistAgentGoal({
  db,
  goal,
  tasks,
  budgetUnits,
  deadlineAt,
  idempotencyKey,
  createdBy = "system_orchestrator",
  now = Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  const plan = createAgentOrchestrationPlan({
    goal,
    tasks,
    budgetUnits,
    deadlineAt,
    now
  });
  const persisted = await persistAgentOrchestrationPlan({
    db,
    plan,
    idempotencyKey,
    createdBy,
    cryptoProvider
  });
  return {
    ...persisted,
    intake: {
      accepted: true,
      persisted: true,
      automaticAssignment: false,
      automaticExecution: false,
      externalProviderCalls: false
    }
  };
}
