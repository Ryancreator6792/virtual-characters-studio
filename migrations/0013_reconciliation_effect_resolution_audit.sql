-- Stage B7: append-only audit receipt for manual effect reconciliation.
-- Additive schema change only; no runtime activation or remote migration.
DROP TRIGGER IF EXISTS agent_task_reconciliation_audit_block_update;
DROP TRIGGER IF EXISTS agent_task_reconciliation_audit_block_delete;
DROP INDEX IF EXISTS idx_agent_task_reconciliation_audit_task;
ALTER TABLE agent_task_reconciliation_audit RENAME TO agent_task_reconciliation_audit_v2;
CREATE TABLE agent_task_reconciliation_audit (
  event_id TEXT PRIMARY KEY NOT NULL
    CHECK (length(event_id) = 32 AND event_id NOT GLOB '*[^0-9a-f]*'),
  task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  actor_id TEXT NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 128),
  event_type TEXT NOT NULL CHECK (event_type IN ('lease_claimed', 'lease_renewed', 'lease_released', 'effect_resolved')),
  generation INTEGER NOT NULL CHECK (generation >= 1),
  expires_at TEXT NOT NULL,
  observed_at TEXT NOT NULL
);
INSERT INTO agent_task_reconciliation_audit
  (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at)
SELECT event_id, task_id, actor_id, event_type, generation, expires_at, observed_at
FROM agent_task_reconciliation_audit_v2;
DROP TABLE agent_task_reconciliation_audit_v2;
CREATE INDEX idx_agent_task_reconciliation_audit_task
ON agent_task_reconciliation_audit(task_id, observed_at DESC, event_id DESC);
CREATE TRIGGER agent_task_reconciliation_audit_block_update
BEFORE UPDATE ON agent_task_reconciliation_audit
BEGIN SELECT RAISE(ABORT, 'Agent task reconciliation audit is append-only'); END;
CREATE TRIGGER agent_task_reconciliation_audit_block_delete
BEFORE DELETE ON agent_task_reconciliation_audit
BEGIN SELECT RAISE(ABORT, 'Agent task reconciliation audit is append-only'); END;
