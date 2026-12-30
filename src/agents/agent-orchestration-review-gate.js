import { listAgentOrchestrationAttemptEvents } from "./agent-orchestration-attempt-lifecycle.js";
import { listAgentOrchestrationIndependentReviews } from "./agent-orchestration-independent-review.js";

const OUTCOMES = new Set(["approved", "rejected", "needs_revision"]);

function fail(message) {
  throw new Error("Orchestration review gate: " + message);
}

/**
 * Reads the attempt lifecycle and immutable review history directly from the
 * trusted D1 binding before evaluating the review policy. Caller-supplied
 * readback objects and integrity flags are deliberately not accepted.
 *
 * This is a read-only policy decision. It does not change task state, authorize
 * tools, dispatch work, or permit external side effects.
 */
export async function evaluateAgentOrchestrationReviewGate({
  db, attemptId, requiredReviewers = 1
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    fail("a trusted D1 database binding is required.");
  }
  if (typeof attemptId !== "string" || !attemptId.trim() || attemptId.trim().length > 96) {
    fail("attemptId is invalid.");
  }
  if (!Number.isSafeInteger(requiredReviewers) || requiredReviewers < 1 || requiredReviewers > 3) {
    fail("required reviewer count must be between 1 and 3.");
  }

  const id = attemptId.trim();
  const lifecycleReadback = await listAgentOrchestrationAttemptEvents({ db, attemptId: id });
  const reviewReadback = await listAgentOrchestrationIndependentReviews({ db, attemptId: id });
  if (lifecycleReadback.integrity?.verified !== true ||
      lifecycleReadback.integrity?.readOnly !== true ||
      reviewReadback.integrity?.verified !== true ||
      reviewReadback.integrity?.readOnly !== true) {
    fail("database-backed verified read-only evidence is required.");
  }

  const attempt = lifecycleReadback.attempt;
  if (!attempt || attempt.attemptId !== id ||
      typeof attempt.agentId !== "string" || attempt.status !== "completed" ||
      lifecycleReadback.attemptId !== id ||
      lifecycleReadback.projection?.status !== "completed" ||
      lifecycleReadback.projection?.terminal !== true ||
      reviewReadback.attemptId !== id ||
      !Array.isArray(reviewReadback.reviews)) {
    fail("database evidence must refer to the same completed attempt.");
  }

  const latestByReviewer = new Map();
  for (const review of reviewReadback.reviews) {
    if (!review || review.attemptId !== id ||
        typeof review.reviewerId !== "string" || !review.reviewerId.trim() ||
        review.reviewerId === attempt.agentId ||
        !Number.isSafeInteger(review.reviewVersion) || review.reviewVersion < 1 ||
        !OUTCOMES.has(review.outcome) ||
        typeof review.evidenceDigest !== "string" ||
        !/^[a-f0-9]{64}$/.test(review.evidenceDigest) ||
        typeof review.reviewId !== "string" || !review.reviewId) {
      fail("persisted review history contains invalid, self-authored, or foreign evidence.");
    }
    const prior = latestByReviewer.get(review.reviewerId);
    if (prior && review.reviewVersion <= prior.reviewVersion) {
      fail("persisted review history ordering or identity is invalid.");
    }
    latestByReviewer.set(review.reviewerId, review);
  }

  const latest = [...latestByReviewer.values()];
  const approved = latest.filter(review => review.outcome === "approved");
  const rejected = latest.filter(review => review.outcome === "rejected");
  const needsRevision = latest.filter(review => review.outcome === "needs_revision");
  const accepted = rejected.length === 0 && needsRevision.length === 0 &&
    approved.length >= requiredReviewers;
  return {
    attemptId: id,
    accepted,
    requiredReviewers,
    independentReviewerCount: latest.length,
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
      databaseBackedEvidence: true,
      callerSuppliedReadbacksAccepted: false,
      taskStateChanged: false,
      executionAuthorized: false,
      toolInvoked: false,
      externalProviderCalls: false
    }
  };
}
