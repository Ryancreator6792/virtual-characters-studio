-- Durable consumer inbox with persistent deduplication and fenced reservations.
CREATE TABLE agent_task_queue_inbox (
  event_id TEXT PRIMARY KEY NOT NULL CHECK (length(event_id) BETWEEN 16 AND 128),
  task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 1 AND 256),
  state TEXT NOT NULL DEFAULT 'processing' CHECK (state IN ('processing', 'processed')),
  lease_token TEXT CHECK (lease_token IS NULL OR length(lease_token) BETWEEN 32 AND 128),
  lease_expires_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  outcome TEXT CHECK (outcome IS NULL OR length(outcome) BETWEEN 1 AND 80),
  received_at TEXT NOT NULL,
  processed_at TEXT,
  CHECK (
    (state = 'processing' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL AND processed_at IS NULL)
    OR
    (state = 'processed' AND lease_token IS NULL AND lease_expires_at IS NULL AND processed_at IS NOT NULL)
  )
);
CREATE INDEX idx_agent_task_queue_inbox_task
ON agent_task_queue_inbox(task_id, received_at);
