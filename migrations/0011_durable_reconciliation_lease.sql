-- Stage B5: isolated manual reconciliation lease domain.
-- Additive schema only. No runtime route, executor, Queue, Cron, remote D1,
-- or Production activation is included in this migration.

CREATE TABLE agent_task_reconciliation_leases (
  task_id INTEGER PRIMARY KEY NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  actor_id TEXT
    CHECK (actor_id IS NULL OR length(actor_id) BETWEEN 1 AND 128),
  lease_token TEXT
    CHECK (lease_token IS NULL OR (
      length(lease_token) = 64 AND lease_token NOT GLOB '*[^0-9a-f]*'
    )),
  generation INTEGER NOT NULL DEFAULT 0
    CHECK (generation >= 0),
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (lease_token IS NULL AND actor_id IS NULL AND expires_at IS NULL)
    OR
    (lease_token IS NOT NULL AND actor_id IS NOT NULL AND expires_at IS NOT NULL)
  )
);

CREATE INDEX idx_agent_task_reconciliation_leases_expiry
ON agent_task_reconciliation_leases(expires_at)
WHERE lease_token IS NOT NULL;

CREATE TABLE agent_task_reconciliation_audit (
  event_id TEXT PRIMARY KEY NOT NULL
    CHECK (
      length(event_id) = 32
      AND event_id NOT GLOB '*[^0-9a-f]*'
    ),
  task_id INTEGER NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  actor_id TEXT NOT NULL
    CHECK (length(actor_id) BETWEEN 1 AND 128),
  event_type TEXT NOT NULL
    CHECK (event_type IN ('lease_claimed')),
  generation INTEGER NOT NULL
    CHECK (generation >= 1),
  expires_at TEXT NOT NULL,
  observed_at TEXT NOT NULL
);

CREATE INDEX idx_agent_task_reconciliation_audit_task
ON agent_task_reconciliation_audit(task_id, observed_at DESC, event_id DESC);

CREATE TRIGGER agent_task_reconciliation_audit_block_update
BEFORE UPDATE ON agent_task_reconciliation_audit
BEGIN
  SELECT RAISE(ABORT, 'Agent task reconciliation audit is append-only');
END;

CREATE TRIGGER agent_task_reconciliation_audit_block_delete
BEFORE DELETE ON agent_task_reconciliation_audit
BEGIN
  SELECT RAISE(ABORT, 'Agent task reconciliation audit is append-only');
END;
