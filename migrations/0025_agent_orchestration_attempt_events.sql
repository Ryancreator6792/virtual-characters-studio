-- Append-only lifecycle evidence for durable orchestration attempts.
ALTER TABLE agent_orchestration_attempts ADD COLUMN result_json TEXT;
ALTER TABLE agent_orchestration_attempts ADD COLUMN checkpoint_json TEXT;
ALTER TABLE agent_orchestration_attempts ADD COLUMN lifecycle_nonce TEXT;

CREATE TABLE IF NOT EXISTS agent_orchestration_attempt_events (
  event_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES agent_orchestration_attempts(attempt_id),
  event_sequence INTEGER NOT NULL CHECK (event_sequence > 0),
  event_type TEXT NOT NULL CHECK (event_type IN ('attempt_started', 'lease_renewed', 'attempt_completed', 'attempt_failed', 'attempt_cancelled')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
  lease_generation INTEGER NOT NULL CHECK (lease_generation > 0),
  idempotency_key TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(attempt_id, event_sequence),
  UNIQUE(attempt_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_attempt_events_sequence
  ON agent_orchestration_attempt_events(attempt_id, event_sequence);
CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_attempt_events_no_update
BEFORE UPDATE ON agent_orchestration_attempt_events
BEGIN
  SELECT RAISE(ABORT, 'orchestration attempt events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_attempt_events_no_delete
BEFORE DELETE ON agent_orchestration_attempt_events
BEGIN
  SELECT RAISE(ABORT, 'orchestration attempt events are append-only');
END;
