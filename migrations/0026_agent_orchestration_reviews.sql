-- Independent quality review evidence. Reviews are immutable and never execute work.
CREATE TABLE IF NOT EXISTS agent_orchestration_reviews (
  review_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES agent_orchestration_attempts(attempt_id),
  reviewer_id TEXT NOT NULL,
  review_version INTEGER NOT NULL CHECK (review_version BETWEEN 1 AND 5),
  outcome TEXT NOT NULL CHECK (outcome IN ('approved', 'rejected', 'needs_revision')),
  evidence_digest TEXT NOT NULL CHECK (
    length(evidence_digest) = 64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'
  ),
  evidence_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(attempt_id, reviewer_id, review_version),
  UNIQUE(attempt_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_reviews_attempt_version
  ON agent_orchestration_reviews(attempt_id, review_version, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_reviews_reviewer_created
  ON agent_orchestration_reviews(reviewer_id, created_at);
CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_reviews_no_update
BEFORE UPDATE ON agent_orchestration_reviews
BEGIN
  SELECT RAISE(ABORT, 'orchestration reviews are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_reviews_no_delete
BEFORE DELETE ON agent_orchestration_reviews
BEGIN
  SELECT RAISE(ABORT, 'orchestration reviews are append-only');
END;
