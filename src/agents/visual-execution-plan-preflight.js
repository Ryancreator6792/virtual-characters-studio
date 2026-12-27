const PLAN_FLAGS = Object.freeze([
  "executionEnabled",
  "generationEnabled",
  "externalAiCallsEnabled",
  "paidGenerationEnabled",
  "publishingEnabled"
]);

function result(status, reason, fields = {}) {
  return Object.freeze({
    status,
    reason,
    reviewGateSatisfied: status === "review_gate_satisfied",
    generationAuthorized: false,
    executionInvoked: false,
    queuePublished: false,
    providerInvocation: false,
    separateGenerationAuthorizationRequired: true,
    ...fields
  });
}

/**
 * Evaluates only whether the latest owner review approves the exact current
 * visual execution plan version. This is a read-only gate report, not
 * generation authorization or execution authority.
 */
export function evaluateVisualExecutionPlanPreflight({
  taskId,
  plan,
  planFingerprint,
  reviews,
  observedAt
} = {}) {
  if (!Number.isSafeInteger(taskId) || taskId < 1 ||
      !plan || typeof plan !== "object" || Array.isArray(plan) ||
      plan.documentType !== "episode_visual_execution_plan" ||
      plan.schemaVersion !== "1.0.0" ||
      plan.generationMode !== "deterministic_transform" ||
      typeof planFingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(planFingerprint) ||
      !Array.isArray(reviews) ||
      typeof observedAt !== "string" ||
      !Number.isFinite(Date.parse(observedAt))) {
    return result("unavailable", "preflight_input_invalid");
  }

  const policy = plan.executionPolicy;
  if (!policy || typeof policy !== "object" || Array.isArray(policy) ||
      policy.mode !== "review_only" ||
      PLAN_FLAGS.some(flag => policy[flag] !== false) ||
      policy.requiresHumanReview !== true ||
      policy.ownerApprovalRequiredForGeneration !== true) {
    return result("blocked", "plan_safety_contract_invalid", {
      taskId,
      observedAt,
      planFingerprint
    });
  }

  const latest = reviews[0] ?? null;
  const review = latest && {
    decision: latest.decision,
    createdAt: latest.created_at ?? null,
    matchesCurrentPlan: latest.plan_fingerprint === planFingerprint
  };

  if (!latest) {
    return result("owner_review_required", "owner_review_missing", {
      taskId,
      observedAt,
      planFingerprint,
      latestReview: null
    });
  }

  if (!review.matchesCurrentPlan) {
    return result("owner_review_required", "latest_review_is_stale", {
      taskId,
      observedAt,
      planFingerprint,
      latestReview: review
    });
  }

  if (latest.reviewed_by !== "owner") {
    return result("blocked", "latest_review_principal_invalid", {
      taskId,
      observedAt,
      planFingerprint,
      latestReview: review
    });
  }

  if (latest.decision !== "approved") {
    return result("blocked", latest.decision === "rejected"
      ? "latest_review_rejected"
      : "latest_review_decision_invalid", {
      taskId,
      observedAt,
      planFingerprint,
      latestReview: review
    });
  }

  return result("review_gate_satisfied", "current_plan_version_approved", {
    taskId,
    observedAt,
    planFingerprint,
    latestReview: review,
    nextStep: "separate_generation_authorization_required"
  });
}
