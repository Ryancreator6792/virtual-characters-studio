const OUTCOMES = new Set(["approved", "rejected", "needs_revision"]);

function fail(message) {
  throw new Error("Orchestration review gate: " + message);
}

/**
 * Evaluates whether a completed attempt has the required independent review.
 * This is a read-only policy decision. It does not change task state, authorize
 * tools, dispatch work, or permit external side effects.
 */
export function evaluateAgentOrchestrationReviewGate({
  attemptReadback, lifecycleReadback, reviewReadback,
  requiredReviewers = 1
} = {}) {
  if (attemptReadback?.integrity?.verified !== true ||
      attemptReadback?.integrity?.readOnly !== true ||
      lifecycleReadback?.integrity?.verified !== true ||
      lifecycleReadback?.integrity?.readOnly !== true ||
      reviewReadback?.integrity?.verified !== true ||
      reviewReadback?.integrity?.readOnly !== true) {
    fail("verified read-only attempt, lifecycle, and review readbacks are required.");
  }
  const attempt = attemptReadback.attempt;
  if (!attempt || typeof attempt.attemptId !== "string" ||
      typeof attempt.agentId !== "string" || attempt.status !== "completed" ||
      lifecycleReadback.attemptId !== attempt.attemptId ||
      lifecycleReadback.projection?.status !== "completed" ||
      lifecycleReadback.projection?.terminal !== true ||
      reviewReadback.attemptId !== attempt.attemptId ||
      !Array.isArray(reviewReadback.reviews)) {
    fail("all review evidence must refer to the same completed attempt.");
  }
  if (!Number.isSafeInteger(requiredReviewers) || requiredReviewers < 1 || requiredReviewers > 3) {
    fail("required reviewer count must be between 1 and 3.");
  }
  const reviewers = new Set();
  const latestByReviewer = new Map();
  for (const review of reviewReadback.reviews) {
    if (!review || review.attemptId !== attempt.attemptId ||
        typeof review.reviewerId !== "string" || !review.reviewerId.trim() ||
        review.reviewerId === attempt.agentId ||
        !Number.isSafeInteger(review.reviewVersion) || review.reviewVersion < 1 ||
        !OUTCOMES.has(review.outcome) ||
        typeof review.evidenceDigest !== "string" ||
        !/^[a-f0-9]{64}$/.test(review.evidenceDigest) ||
        typeof review.reviewId !== "string" || !review.reviewId) {
      fail("review history contains invalid, self-authored, or foreign evidence.");
    }
    const prior = latestByReviewer.get(review.reviewerId);
    if (prior && (review.reviewVersion < prior.reviewVersion ||
        (review.reviewVersion === prior.reviewVersion && review.reviewId === prior.reviewId))) {
      fail("review history ordering or identity is invalid.");
    }
    if (!prior || review.reviewVersion > prior.reviewVersion) {
      latestByReviewer.set(review.reviewerId, review);
    }
    reviewers.add(review.reviewerId);
  }
  const latest = [...latestByReviewer.values()];
  const approved = latest.filter(review => review.outcome === "approved");
  const rejected = latest.filter(review => review.outcome === "rejected");
  const needsRevision = latest.filter(review => review.outcome === "needs_revision");
  const accepted = rejected.length === 0 && needsRevision.length === 0 &&
    approved.length >= requiredReviewers;
  return {
    attemptId: attempt.attemptId,
    accepted,
    requiredReviewers,
    independentReviewerCount: reviewers.size,
    approvedReviewerCount: approved.length,
    rejectedReviewerCount: rejected.length,
    needsRevisionReviewerCount: needsRevision.length,
    latestReviews: latest.map(review => ({
      reviewId: review.reviewId,
      reviewerId: review.reviewerId,
      reviewVersion: review.reviewVersion,
      outcome: review.outcome,
      evidenceDigest: review.evidenceDigest
    })),
    decision: accepted ? "independent_review_approved" :
      rejected.length ? "independent_review_rejected" :
      needsRevision.length ? "independent_review_requires_revision" :
      "independent_review_pending",
    safety: {
      readOnly: true,
      taskStateChanged: false,
      executionAuthorized: false,
      toolInvoked: false,
      externalProviderCalls: false
    }
  };
}
