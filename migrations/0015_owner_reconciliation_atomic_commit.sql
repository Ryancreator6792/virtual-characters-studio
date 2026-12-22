-- Stage B8: durable linkage across owner approval, effect resolution, and lease release.
-- This is additive and repository-only until a separately approved Non-Production migration.

CREATE TABLE owner_reconciliation_resolution_commits (
  approval_id TEXT PRIMARY KEY NOT NULL
    REFERENCES owner_reconciliation_approval_audit(approval_id) ON DELETE RESTRICT,
  task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  effect_id INTEGER NOT NULL REFERENCES agent_task_effects(id) ON DELETE RESTRICT,
  resolution TEXT NOT NULL CHECK (resolution IN ('applied', 'not_applied')),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 1 AND 256),
  request_fingerprint TEXT NOT NULL
    CHECK (length(request_fingerprint) = 64 AND request_fingerprint NOT GLOB '*[^0-9a-f]*'),
  evidence_digest TEXT NOT NULL
    CHECK (length(evidence_digest) = 64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'),
  reconciliation_event_id TEXT NOT NULL UNIQUE
    REFERENCES agent_task_reconciliation_audit(event_id) ON DELETE RESTRICT,
  lease_generation INTEGER NOT NULL CHECK (lease_generation >= 1),
  committed_at TEXT NOT NULL,
  UNIQUE (task_id, effect_id)
);

CREATE INDEX idx_owner_reconciliation_resolution_commits_task
ON owner_reconciliation_resolution_commits(task_id, committed_at DESC);

CREATE TRIGGER owner_reconciliation_resolution_commits_block_update
BEFORE UPDATE ON owner_reconciliation_resolution_commits
BEGIN SELECT RAISE(ABORT, 'Owner reconciliation resolution commits are immutable'); END;

CREATE TRIGGER owner_reconciliation_resolution_commits_block_delete
BEFORE DELETE ON owner_reconciliation_resolution_commits
BEGIN SELECT RAISE(ABORT, 'Owner reconciliation resolution commits are append-only'); END;
