-- Stage A1: additive durable task recovery metadata.
-- Existing task rows are preserved and classified as legacy; no task is auto-retried.

ALTER TABLE agent_tasks ADD COLUMN idempotency_scope TEXT
  CHECK (idempotency_scope IS NULL OR length(idempotency_scope) BETWEEN 1 AND 128);

ALTER TABLE agent_tasks ADD COLUMN idempotency_key TEXT
  CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 256);

ALTER TABLE agent_tasks ADD COLUMN request_fingerprint TEXT
  CHECK (request_fingerprint IS NULL OR length(request_fingerprint) BETWEEN 1 AND 128);

ALTER TABLE agent_tasks ADD COLUMN lease_token TEXT
  CHECK (lease_token IS NULL OR length(lease_token) BETWEEN 16 AND 128);

ALTER TABLE agent_tasks ADD COLUMN lease_expires_at TEXT;
ALTER TABLE agent_tasks ADD COLUMN heartbeat_at TEXT;

ALTER TABLE agent_tasks ADD COLUMN lease_generation INTEGER NOT NULL DEFAULT 0
  CHECK (lease_generation >= 0);

ALTER TABLE agent_tasks ADD COLUMN next_attempt_at TEXT;

-- 'legacy' prevents existing processing rows from being mistaken for safe-to-retry work.
ALTER TABLE agent_tasks ADD COLUMN recovery_state TEXT NOT NULL DEFAULT 'legacy'
  CHECK (recovery_state IN (
    'legacy',
    'ready',
    'retry_wait',
    'awaiting_reconciliation',
    'dead_letter',
    'cancelled'
  ));

ALTER TABLE agent_tasks ADD COLUMN stage_key TEXT
  CHECK (stage_key IS NULL OR length(stage_key) BETWEEN 1 AND 128);

ALTER TABLE agent_tasks ADD COLUMN stage_version TEXT
  CHECK (stage_version IS NULL OR length(stage_version) BETWEEN 1 AND 64);

ALTER TABLE agent_tasks ADD COLUMN checkpoint_json TEXT
  CHECK (checkpoint_json IS NULL OR length(checkpoint_json) <= 16000);

CREATE UNIQUE INDEX idx_agent_tasks_idempotency_scope_key
ON agent_tasks(idempotency_scope, idempotency_key)
WHERE idempotency_scope IS NOT NULL AND idempotency_key IS NOT NULL;

CREATE INDEX idx_agent_tasks_recovery_due
ON agent_tasks(status, recovery_state, next_attempt_at);

CREATE INDEX idx_agent_tasks_lease_expiry
ON agent_tasks(status, lease_expires_at)
WHERE lease_expires_at IS NOT NULL;

CREATE TABLE agent_task_events (
  event_id TEXT PRIMARY KEY NOT NULL
    CHECK (length(event_id) BETWEEN 16 AND 128),
  task_id INTEGER NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL
    CHECK (length(event_type) BETWEEN 1 AND 80),
  lease_generation INTEGER
    CHECK (lease_generation IS NULL OR lease_generation >= 0),
  stage_key TEXT
    CHECK (stage_key IS NULL OR length(stage_key) BETWEEN 1 AND 128),
  correlation_id TEXT
    CHECK (correlation_id IS NULL OR length(correlation_id) <= 128),
  details_json TEXT
    CHECK (details_json IS NULL OR length(details_json) <= 4000),
  created_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_agent_task_events_task_created
ON agent_task_events(task_id, created_at, event_id);

CREATE INDEX idx_agent_task_events_correlation
ON agent_task_events(correlation_id)
WHERE correlation_id IS NOT NULL;

CREATE TRIGGER agent_task_events_block_update
BEFORE UPDATE ON agent_task_events
BEGIN
  SELECT RAISE(ABORT, 'Agent task events are append-only');
END;

CREATE TRIGGER agent_task_events_block_delete
BEFORE DELETE ON agent_task_events
BEGIN
  SELECT RAISE(ABORT, 'Agent task events are append-only');
END;

CREATE TABLE agent_task_outbox (
  event_id TEXT PRIMARY KEY NOT NULL
    REFERENCES agent_task_events(event_id) ON DELETE RESTRICT,
  task_id INTEGER NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  dedupe_key TEXT NOT NULL UNIQUE
    CHECK (length(dedupe_key) BETWEEN 1 AND 256),
  event_type TEXT NOT NULL
    CHECK (length(event_type) BETWEEN 1 AND 80),
  payload_json TEXT NOT NULL
    CHECK (length(payload_json) <= 4000),
  delivery_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (delivery_state IN ('pending', 'delivering', 'delivered', 'dead_letter')),
  attempt_count INTEGER NOT NULL DEFAULT 0
    CHECK (attempt_count >= 0),
  available_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  lease_token TEXT
    CHECK (lease_token IS NULL OR length(lease_token) BETWEEN 16 AND 128),
  lease_expires_at TEXT,
  created_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  delivered_at TEXT
);

CREATE INDEX idx_agent_task_outbox_delivery
ON agent_task_outbox(delivery_state, available_at, created_at);

CREATE INDEX idx_agent_task_outbox_task_created
ON agent_task_outbox(task_id, created_at);
