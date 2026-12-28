import { runObserverChecks } from "../agents/observer-checks.js";
import { getPrioritizedAgentTaskQueue } from "../agents/agent-task-queue-store.js";
import { getAIBudgetReport } from "../ai/budget-report.js";
import { getOwnerReconciliationQueue } from "../agents/owner-reconciliation-queue-read-model.js";
import { scanDurableTaskRecoveryCandidates } from "../agents/agent-task-recovery-candidate-scanner.js";
import { getOwnerManualResumeDispatchOverview } from "../agents/owner-manual-resume-dispatch-overview.js";
import { inspectOwnerManualResumeDispatch } from "../agents/owner-manual-resume-dispatch-inspection.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const DISPATCH_INSPECTION_PREFIX = "/api/companion/owner/manual-resume-dispatch-inspections/";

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

async function readSection(loader) {
  try {
    return {
      status: "available",
      data: await loader()
    };
  } catch {
    return {
      status: "unavailable",
      data: null
    };
  }
}

/**
 * Return a read-only operational snapshot to the authenticated Owner Companion.
 * This route never writes to D1, invokes AI, executes tasks, or changes budgets.
 */
export async function handleOwnerCompanionOverviewRoute(request, env, access) {
  const url = new URL(request.url);
  const isDispatchInspection = url.pathname.startsWith(DISPATCH_INSPECTION_PREFIX);
  if (url.pathname !== "/api/companion/owner/overview" && !isDispatchInspection) {
    return null;
  }

  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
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
    return jsonResponse({
      error: "Operations database is unavailable."
    }, 503);
  }

  if (isDispatchInspection) {
    const rawTaskId = url.pathname.slice(DISPATCH_INSPECTION_PREFIX.length);
    if (!/^[1-9][0-9]{0,15}$/.test(rawTaskId)) {
      return jsonResponse({ error: "A positive task ID is required." }, 400);
    }
    const taskId = Number(rawTaskId);
    if (!Number.isSafeInteger(taskId)) {
      return jsonResponse({ error: "A positive task ID is required." }, 400);
    }
    try {
      const inspection = await inspectOwnerManualResumeDispatch({ db: env.DB, taskId });
      return jsonResponse({
        success: true,
        inspection,
        safety: {
          ownerAuthenticated: true,
          readOnly: true,
          databaseWrites: false,
          queuePublication: false,
          taskExecution: false,
          providerInvocation: false
        }
      });
    } catch {
      return jsonResponse({ error: "Manual-resume dispatch inspection is currently unavailable." }, 503);
    }
  }

  const [observer, queue, budget, reconciliation, recoveryCandidates, manualResumeDispatch] = await Promise.all([
    readSection(() => runObserverChecks({ env })),
    readSection(() => getPrioritizedAgentTaskQueue({
      db: env.DB,
      limit: 20
    })),
    readSection(() => getAIBudgetReport({
      db: env.DB
    })),
    readSection(() => getOwnerReconciliationQueue({
      db: env.DB,
      limit: 20
    })),
    readSection(() => scanDurableTaskRecoveryCandidates({
      db: env.DB,
      limit: 20
    })),
    readSection(() => getOwnerManualResumeDispatchOverview({ db: env.DB, limit: 20 }))
  ]);

  return jsonResponse({
    success: true,
    generatedAt: new Date().toISOString(),
    sections: {
      observer,
      queue,
      budget,
      reconciliation,
      recoveryCandidates,
      manualResumeDispatch
    },
    safety: {
      readOnly: true,
      databaseWrites: false,
      taskExecution: false,
      aiCalls: false,
      paidServices: false,
      budgetChanges: false,
      externalCommunications: false,
      reconciliationMutation: false,
      recoveryExecution: false,
      outboxDispatch: false
    }
  });
}
