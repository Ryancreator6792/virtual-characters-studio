-- Stage B7: durable single-use owner reconciliation approvals.
-- Additive isolated storage only. No route, issuer, executor, Queue, Cron,
-- remote D1 migration, Worker wiring, or Production activation is included.

CREATE TABLE owner_reconciliation_approvals (
  approval_id TEXT PRIMARY KEY NOT NULL
    CHECK (length(approval_id) BETWEEN 1 AND 128),
  owner_id TEXT NOT NULL CHECK (owner_id = 'owner'),
  task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  effect_id INTEGER NOT NULL CHECK (effect_id > 0),
  resolution TEXT NOT NULL CHECK (resolution IN ('applied', 'not_applied')),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 1 AND 256),
  request_fingerprint TEXT NOT NULL
    CHECK (length(request_fingerprint) = 64 AND request_fingerprint NOT GLOB '*[^0-9a-f]*'),
  evidence_digest TEXT NOT NULL
    CHECK (length(evidence_digest) = 64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);

CREATE INDEX idx_owner_reconciliation_approvals_task
ON owner_reconciliation_approvals(task_id, effect_id, expires_at);

CREATE TABLE owner_reconciliation_approval_audit (
  approval_id TEXT PRIMARY KEY NOT NULL
    REFERENCES owner_reconciliation_approvals(approval_id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL CHECK (owner_id = 'owner'),
  task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  effect_id INTEGER NOT NULL CHECK (effect_id > 0),
  resolution TEXT NOT NULL CHECK (resolution IN ('applied', 'not_applied')),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 1 AND 256),
  request_fingerprint TEXT NOT NULL
    CHECK (length(request_fingerprint) = 64 AND request_fingerprint NOT GLOB '*[^0-9a-f]*'),
  evidence_digest TEXT NOT NULL
    CHECK (length(evidence_digest) = 64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'),
  consumed_at TEXT NOT NULL
);

CREATE INDEX idx_owner_reconciliation_approval_audit_task
ON owner_reconciliation_approval_audit(task_id, consumed_at DESC);

CREATE TRIGGER owner_reconciliation_approval_audit_block_update
BEFORE UPDATE ON owner_reconciliation_approval_audit
BEGIN SELECT RAISE(ABORT, 'Owner reconciliation approval audit is append-only'); END;

CREATE TRIGGER owner_reconciliation_approval_audit_block_delete
BEFORE DELETE ON owner_reconciliation_approval_audit
BEGIN SELECT RAISE(ABORT, 'Owner reconciliation approval audit is append-only'); END;
