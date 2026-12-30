import { listAgentOrchestrationAttemptEvents } from "./agent-orchestration-attempt-lifecycle.js";

const REVIEW_OUTCOMES = new Set(["approved", "rejected", "needs_revision"]);

function fail(message) {
undefinedthrow new Error("Orchestration independent review: " + message);
}
function requiredText(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    fail(field + " is invalid.");
  }
  return value.trim();
}
function canonicalize(value, ancestors = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("evidence contains a non-finite number.");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (!value || typeof value !== "object" || ancestors.has(value)) {
    fail("evidence must be acyclic JSON data.");
  }
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    fail("evidence objects must be plain objects.");
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const items = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) fail("evidence arrays must not be sparse.");
        items.push(canonicalize(value[index], ancestors));
      }
      return "[" + items.join(",") + "]";
    }
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key !== "string")) fail("evidence must not contain symbol keys.");
    return "{" + keys.sort().map(key => {
      if (["__proto__", "prototype", "constructor"].includes(key)) fail("evidence contains a forbidden key.");
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        fail("evidence properties must be enumerable data properties.");
      }
      return JSON.stringify(key) + ":" + canonicalize(descriptor.value, ancestors);
    }).join(",") + "}";
  } finally {
    ancestors.delete(value);
  }
}
function bytesToHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function verifyReviewRow(row, cryptoProvider) {
  const review = normalize(row);
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    fail("secure Web Crypto digest support is required to verify stored review evidence.");
  }
  const digest = await cryptoProvider.subtle.digest(
    "SHA-256", new TextEncoder().encode(row.evidence_json)
  );
  if (bytesToHex(new Uint8Array(digest)) !== review.evidenceDigest) {
    fail("stored review evidence digest does not match its content.");
  }
  return review;
}
function normalize(row) {
  if (!row || typeof row.review_id !== "string" || typeof row.attempt_id !== "string" ||
      typeof row.reviewer_id !== "string" || !REVIEW_OUTCOMES.has(row.outcome) ||
      !Number.isSafeInteger(row.review_version) || row.review_version < 1 ||
      typeof row.evidence_digest !== "string" || !/^[a-f0-9]{64}$/.test(row.evidence_digest)) {
    fail("persisted review record is invalid.");
  }
  let evidence;
  try { evidence = JSON.parse(row.evidence_json); } catch { fail("persisted review evidence is invalid."); }
  return {
    reviewId: row.review_id, attemptId: row.attempt_id,
    reviewerId: row.reviewer_id, reviewVersion: row.review_version,
    outcome: row.outcome, evidenceDigest: row.evidence_digest,
    evidence, idempotencyKey: row.idempotency_key,
    reasonCode: row.reason_code, createdAt: row.created_at
  };
}

/**
 * Persists an independent, immutable review of a completed attempt.
 * The attempt and complete lifecycle are loaded and verified directly from
 * D1. Caller-supplied readbacks are never accepted. This records a review;
 * it does not dispatch work, invoke tools, or authorize external effects.
 */
export async function recordAgentOrchestrationIndependentReview({
  db, attemptId, reviewerId, reviewVersion = 1,
  outcome, evidence, idempotencyKey, reasonCode = "independent_quality_review",
  now = Date.now(), cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    fail("a D1 database with atomic batch support is required.");
  }
  const id = requiredText(attemptId, "attemptId", 96);
  const lifecycleReadback = await listAgentOrchestrationAttemptEvents({ db, attemptId: id });
  if (lifecycleReadback.integrity?.verified !== true ||
      lifecycleReadback.integrity?.readOnly !== true ||
      lifecycleReadback.attemptId !== id ||
      lifecycleReadback.projection?.status !== "completed" ||
      lifecycleReadback.projection?.terminal !== true) {
    fail("a database-verified completed attempt and terminal lifecycle are required.");
  }
  const attempt = lifecycleReadback.attempt;
  if (!attempt || attempt.attemptId !== id || attempt.status !== "completed") {
    fail("persisted attempt does not match the verified completed lifecycle.");
  }
  const agentId = requiredText(attempt.agentId, "agentId", 128);
  const reviewer = requiredText(reviewerId, "reviewerId", 128);
  if (reviewer === agentId) fail("the executing agent cannot review its own attempt.");
  if (!Number.isSafeInteger(reviewVersion) || reviewVersion < 1 || reviewVersion > 5) {
    fail("reviewVersion must be between 1 and 5.");
  }
  if (!REVIEW_OUTCOMES.has(outcome)) fail("outcome is invalid.");
  const key = requiredText(idempotencyKey, "idempotencyKey");
  const reason = requiredText(reasonCode, "reasonCode", 128);
  if (!Number.isSafeInteger(now) || now < 0) fail("trusted time is invalid.");
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function" ||
      typeof cryptoProvider.randomUUID !== "function") {
    fail("secure Web Crypto digest and UUID support are required.");
  }
  const canonicalEvidence = canonicalize(evidence);
  if (canonicalEvidence.length > 32_768) fail("evidence exceeds the supported size.");
  const digest = await cryptoProvider.subtle.digest(
    "SHA-256", new TextEncoder().encode(canonicalEvidence)
  );
  const evidenceDigest = bytesToHex(new Uint8Array(digest));
  const evidenceJson = canonicalEvidence;
  const reviewId = cryptoProvider.randomUUID();
  if (typeof reviewId !== "string" || !/^[0-9a-f-]{36}$/i.test(reviewId)) {
    fail("secure review identity generation failed.");
  }
  const createdAt = new Date(now).toISOString();

  const existing = await db.prepare(`
    SELECT review_id, attempt_id, reviewer_id, review_version, outcome,
      evidence_digest, evidence_json, idempotency_key, reason_code, created_at
    FROM agent_orchestration_reviews
    WHERE attempt_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(attemptId, key).first();
  if (existing) {
    const stored = await verifyReviewRow(existing, cryptoProvider);
    if (stored.reviewerId !== reviewer || stored.reviewVersion !== reviewVersion ||
        stored.outcome !== outcome || stored.evidenceDigest !== evidenceDigest ||
        stored.reasonCode !== reason) {
      fail("idempotency key conflicts with a different review request.");
    }
    return { created: false, replayed: true, review: stored,
      safety: { toolInvoked: false, externalProviderCalls: false, executionAuthorized: false } };
  }

  const insert = db.prepare(`
    INSERT INTO agent_orchestration_reviews (
      review_id, attempt_id, reviewer_id, review_version, outcome,
      evidence_digest, evidence_json, idempotency_key, reason_code, created_at
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM agent_orchestration_attempts
      WHERE attempt_id = ? AND agent_id = ? AND status = 'completed'
    )
    AND ? <> ?
    AND EXISTS (
      SELECT 1 FROM agent_orchestration_attempt_events
      WHERE attempt_id = ? AND event_type = 'attempt_completed'
    )
  `).bind(reviewId, attemptId, reviewer, reviewVersion, outcome,
    evidenceDigest, evidenceJson, key, reason, createdAt,
    attemptId, agentId, reviewer, agentId, attemptId);
  await db.batch([insert]);
  const row = await db.prepare(`
    SELECT review_id, attempt_id, reviewer_id, review_version, outcome,
      evidence_digest, evidence_json, idempotency_key, reason_code, created_at
    FROM agent_orchestration_reviews
    WHERE attempt_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(attemptId, key).first();
  if (!row) fail("review insert was rejected by persisted attempt or reviewer constraints.");
  const review = normalize(row);
  if (review.reviewId !== reviewId || review.reviewerId !== reviewer ||
      review.evidenceDigest !== evidenceDigest || review.outcome !== outcome) {
    fail("persisted review does not match the requested independent review.");
  }
  return { created: true, replayed: false, review,
    safety: { toolInvoked: false, externalProviderCalls: false, executionAuthorized: false } };
}

/** Returns the immutable review history for one attempt. */
export async function listAgentOrchestrationIndependentReviews({ db, attemptId } = {}) {
  if (!db || typeof db.prepare !== "function") fail("a D1 database is required.");
  const id = requiredText(attemptId, "attemptId", 96);
  const result = await db.prepare(`
    SELECT review_id, attempt_id, reviewer_id, review_version, outcome,
      evidence_digest, evidence_json, idempotency_key, reason_code, created_at
    FROM agent_orchestration_reviews
    WHERE attempt_id = ? ORDER BY review_version ASC, created_at ASC, review_id ASC
  `).bind(id).all();
  if (!result || !Array.isArray(result.results)) fail("review history could not be read.");
  const reviews = await Promise.all(result.results.map(row => verifyReviewRow(row, globalThis.crypto)));
  if (reviews.some(review => review.attemptId !== id)) fail("review history contains a foreign attempt.");
  return { attemptId: id, reviews, integrity: { verified: true, readOnly: true } };
}