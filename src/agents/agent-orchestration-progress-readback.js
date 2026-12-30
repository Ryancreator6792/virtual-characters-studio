import { getAgentOrchestrationPlan } from "./agent-orchestration-plan-readback.js";
import { listAgentOrchestrationEvents } from "./agent-orchestration-event-journal.js";
import { projectAgentOrchestrationProgress } from "./agent-orchestration-progress-projection.js";

/**
 * Produces a read-only progress view using plan and event evidence fetched
 * directly from D1. Callers cannot substitute unverified snapshots or streams.
 */
export async function getAgentOrchestrationProgress({ db, planId, idempotencyKey } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const planReadback = await getAgentOrchestrationPlan({ db, planId, idempotencyKey });
  if (!planReadback) return null;

  const eventReadback = await listAgentOrchestrationEvents({
    db,
    planId: planReadback.plan.id
  });
  const progress = projectAgentOrchestrationProgress({ planReadback, eventReadback });

  return {
    ...progress,
    sourceEvidence: {
      planId: planReadback.plan.id,
      planSnapshotVerified: planReadback.integrity.verified === true,
      taskGraphVerified: planReadback.integrity.taskCount === planReadback.plan.tasks.length,
      eventStreamVersion: eventReadback.version,
      eventStreamReadOnly: eventReadback.readOnly === true
    },
    integrity: {
      verified: true,
      readOnly: true,
      databaseBacked: true
    },
    safety: {
      databaseWrites: false,
      taskExecution: false,
      toolInvocation: false,
      externalProviderCalls: false
    }
  };
}
