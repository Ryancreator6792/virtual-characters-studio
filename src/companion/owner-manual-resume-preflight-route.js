import { inspectDurableTaskRecovery } from "../agents/agent-task-recovery-inspection.js";
import { evaluateOwnerManualResumeEligibility } from "../agents/owner-manual-resume-eligibility-evaluator.js";
import { createOwnerManualResumeInspectionFingerprint } from "../agents/owner-manual-resume-inspection-fingerprint.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PREFIX = "/api/companion/owner/manual-resume-preflights/";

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

function safeText(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128
    ? value
    : null;
}

function safeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function safeDigest(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value) ? value : null;
}

/**
 * Owner-authenticated, read-only evaluation of the manual-resume policy.
 *
 * A positive result is only a policy candidate. It does not issue or consume
 * authorization, change task state, create dispatch intent, publish Queue
 * work, claim a lease, or invoke a task handler/provider.
 */
export async function handleOwnerManualResumePreflightRoute(
  request,
  env,
  access,
  {
    inspectRecovery = inspectDurableTaskRecovery,
    evaluateEligibility = evaluateOwnerManualResumeEligibility,
    createFingerprint = createOwnerManualResumeInspectionFingerprint,
    now = () => Date.now()
  } = {}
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
    return jsonResponse({ error: "Manual resume preflight storage is unavailable." }, 503);
  }

  try {
    const inspection = await inspectRecovery({ db: env.DB, taskId });
    if (!inspection || inspection.taskId !== taskId) {
      return jsonResponse({ error: "Manual resume preflight returned an invalid inspection." }, 503);
    }

    const fingerprint = await createFingerprint(inspection);
    if (!fingerprint || fingerprint.version !== "v1" || !safeDigest(fingerprint.sha256)) {
      return jsonResponse({ error: "Manual resume inspection fingerprint is unavailable." }, 503);
    }

    const decision = await evaluateEligibility({ inspection, now: now() });
    if (!decision || typeof decision !== "object" ||
        typeof decision.policyEligible !== "boolean" ||
        typeof decision.reason !== "string" ||
        decision.executionInvoked !== false) {
      return jsonResponse({ error: "Manual resume policy evaluation is unavailable." }, 503);
    }

    const checkpoint = inspection.task?.checkpoint;
    const executionPolicy = inspection.executionPolicy;
    return jsonResponse({
      success: true,
      preflight: {
        taskId,
        observedAt: typeof inspection.observedAt === "string" ? inspection.observedAt : null,
        snapshotFingerprint: fingerprint,
        policyProvenance: {
          registryVersion: safeText(executionPolicy?.registryVersion),
          resumePolicyVersion: safeText(executionPolicy?.resumePolicyVersion)
        },
        checkpoint: {
          present: checkpoint?.present === true,
          valid: checkpoint?.valid === true,
          stageKey: safeText(checkpoint?.stageKey),
          stageVersion: safeText(checkpoint?.stageVersion),
          digest: safeDigest(checkpoint?.digest)
        },
        policyEligible: decision.policyEligible,
        reason: safeText(decision.reason) || "policy_result_invalid",
        taskType: safeText(decision.taskType),
        agentRole: safeText(decision.agentRole),
        attempts: safeCount(decision.attempts),
        maxAttempts: safeCount(decision.maxAttempts),
        effectCount: safeCount(decision.effectCount),
        resumeAuthorized: false,
        authorizationRequired: true,
        atomicCommitRequired: true,
        executionInvoked: false
      },
      safety: {
        ownerAuthenticated: true,
        readOnly: true,
        databaseWrites: false,
        authorizationIssued: false,
        authorizationConsumed: false,
        taskMutation: false,
        dispatchIntentCreated: false,
        queuePublished: false,
        taskExecution: false,
        providerInvocation: false
      }
    });
  } catch {
    return jsonResponse({
      error: "Manual resume preflight is currently unavailable."
    }, 503);
  }
}
