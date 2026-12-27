import { inspectDurableTaskRecovery } from "../agents/agent-task-recovery-inspection.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PREFIX = "/api/companion/owner/recovery-inspections/";

function jsonResponse(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function safeSection(section) {
  if (!section || typeof section !== "object") return null;
  return {
    source: section.source ?? null,
    observedAt: section.observedAt ?? null,
    status: section.status ?? null,
    records: Number.isSafeInteger(section.records) ? section.records : 0
  };
}

function safeInspectionView(report) {
  const task = report.task ?? null;
  const evidence = report.evidence ?? {};
  const budget = report.budgetReservations ?? {};
  const lease = report.reconciliationLease ?? {};
  const approvals = report.approvals ?? {};
  const commits = report.commits ?? {};

  return {
    taskId: report.taskId,
    observedAt: report.observedAt,
    classification: report.classification,
    safeToResume: false,
    executionInvoked: false,
    task: task ? {
      agentRole: task.agentRole,
      taskType: task.taskType,
      status: task.status,
      recoveryState: task.recoveryState,
      leaseGeneration: task.leaseGeneration,
      recoveryTransitionId: task.recoveryTransitionId,
      attempts: task.attempts,
      lease: {
        hasToken: task.lease?.hasToken === true,
        active: task.lease?.active === true,
        expiresAt: task.lease?.expiresAt ?? null
      },
      checkpoint: task.checkpoint ? {
        present: task.checkpoint.present === true,
        valid: task.checkpoint.valid === true,
        stageKey: task.checkpoint.stageKey ?? null,
        stageVersion: task.checkpoint.stageVersion ?? null,
        digest: task.checkpoint.digest ?? null
      } : null,
      nextAttemptAt: task.nextAttemptAt ?? null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt
    } : null,
    executionPolicy: report.executionPolicy ? {
      registryVersion: report.executionPolicy.registryVersion ?? null,
      resumePolicyVersion: report.executionPolicy.resumePolicyVersion ?? null,
      agentEnabled: report.executionPolicy.agentEnabled === true,
      agentMaxRetries: report.executionPolicy.agentMaxRetries ?? null,
      maxAttempts: report.executionPolicy.maxAttempts ?? null,
      durableExecutorAllowed: report.executionPolicy.durableExecutorAllowed === true,
      restartSafeWithoutCheckpoint: report.executionPolicy.restartSafeWithoutCheckpoint === true,
      checkpointResumeEnabled: report.executionPolicy.checkpointResumeEnabled === true
    } : null,
    evidence: {
      verified: evidence.verified === true,
      effectCount: evidence.effectCount ?? 0,
      auditCount: evidence.auditCount ?? 0,
      unknownEffectCount: evidence.unknownEffectCount ?? 0,
      effects: Array.isArray(evidence.effects) ? evidence.effects.map(effect => ({
        effectId: effect.effectId,
        state: effect.state,
        operationType: effect.operationType,
        attemptGeneration: effect.attemptGeneration,
        lastLeaseGeneration: effect.lastLeaseGeneration,
        createdAt: effect.createdAt,
        updatedAt: effect.updatedAt,
        resolvedAt: effect.resolvedAt
      })) : [],
      issues: Array.isArray(evidence.issues)
        ? evidence.issues.map(issue => ({ code: issue.code }))
        : []
    },
    reconciliationLease: {
      present: lease.present === true,
      active: lease.active === true,
      generation: lease.generation ?? null,
      expiresAt: lease.expiresAt ?? null
    },
    approvals: {
      count: approvals.count ?? 0,
      pendingCount: approvals.pendingCount ?? 0,
      consumedCount: approvals.consumedCount ?? 0,
      revokedCount: approvals.revokedCount ?? 0
    },
    budgetReservations: {
      status: budget.status ?? "unavailable",
      count: budget.count ?? 0,
      matchedCount: budget.matchedCount ?? 0,
      unmatchedCount: budget.unmatchedCount ?? 0,
      reservedCount: budget.reservedCount ?? 0,
      completedCount: budget.completedCount ?? 0,
      releasedCount: budget.releasedCount ?? 0
    },
    commits: {
      count: commits.count ?? 0,
      outcomes: Array.isArray(commits.outcomes) ? commits.outcomes.map(item => ({
        effectId: item.effectId,
        resolution: item.resolution,
        leaseGeneration: item.leaseGeneration,
        committedAt: item.committedAt
      })) : []
    },
    sections: {
      task: safeSection(report.sections?.task),
      effects: safeSection(report.sections?.effects),
      reconciliationLease: safeSection(report.sections?.reconciliationLease),
      approvals: safeSection(report.sections?.approvals),
      budgetReservations: safeSection(report.sections?.budgetReservations),
      commits: safeSection(report.sections?.commits)
    }
  };
}

/**
 * Owner-authenticated, read-only inspection of one durable recovery candidate.
 * The response is an explicit privacy-minimized view of the inspection report.
 */
export async function handleOwnerRecoveryInspectionRoute(
  request,
  env,
  access,
  { inspectRecovery = inspectDurableTaskRecovery } = {}
) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ROUTE_PREFIX)) return null;

  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const rawTaskId = url.pathname.slice(ROUTE_PREFIX.length);
  if (!/^[1-9][0-9]{0,15}$/.test(rawTaskId)) {
    return jsonResponse({ error: "A positive task ID is required." }, 400);
  }
  const taskId = Number(rawTaskId);
  if (!Number.isSafeInteger(taskId)) {
    return jsonResponse({ error: "A positive task ID is required." }, 400);
  }

  const resolution = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
  if (!resolution.ok) {
    return jsonResponse({
      error: resolution.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, resolution.status);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Recovery inspection storage is unavailable." }, 503);
  }

  let report;
  try {
    report = await inspectRecovery({ db: env.DB, taskId });
  } catch {
    return jsonResponse({ error: "Recovery inspection is currently unavailable." }, 503);
  }

  if (!report || report.taskId !== taskId) {
    return jsonResponse({ error: "Recovery inspection returned an invalid report." }, 503);
  }

  return jsonResponse({
    success: true,
    inspection: safeInspectionView(report),
    safety: {
      ownerAuthenticated: true,
      readOnly: true,
      databaseWrites: false,
      authorizationIssued: false,
      authorizationConsumed: false,
      taskMutation: false,
      taskExecution: false,
      queueDispatch: false,
      providerInvocation: false
    }
  });
}
