-- Stage B3: append-only, privacy-minimized durable recovery decision audit.
-- Additive schema only. No migration is executed against remote or Production D1 here.

CREATE TABLE agent_task_recovery_audit (
  event_id TEXT PRIMARY KEY NOT NULL
    CHECK (
      length(event_id) = 32
      AND event_id NOT GLOB '*[^0-9a-f]*'
    ),
  task_id INTEGER NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  agent_id TEXT NOT NULL
    CHECK (length(agent_id) BETWEEN 1 AND 128),
  stage TEXT NOT NULL
    CHECK (stage IN ('dry_run', 'preview', 'recover')),
  decision TEXT NOT NULL
    CHECK (decision IN (
      'skip', 'defer', 'requires_recovery_classification',
      'eligible_for_executor_preflight', 'reclaim_ready',
      'awaiting_reconciliation', 'dead_letter', 'error',
      'execution_attempted', 'unspecified'
    )),
  reason_code TEXT NOT NULL
    CHECK (reason_code IN (
      'task_not_found', 'task_identity_mismatch', 'lease_not_expired',
      'expired_lease_requires_side_effect_journal_and_retry_policy',
      'due_retry_still_requires_allowlist_and_authorization_checks',
      'retry_not_due', 'reconciliation_required', 'task_not_recovery_eligible',
      'recovery_failed_closed', 'executor_failed_closed',
      'task_not_found_or_agent_mismatch', 'lease_active',
      'lease_changed_or_already_recovered', 'unspecified'
    )),
  observed_at TEXT NOT NULL,
  created_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_agent_task_recovery_audit_task_created
ON agent_task_recovery_audit(task_id, created_at DESC, event_id DESC);

CREATE INDEX idx_agent_task_recovery_audit_created
ON agent_task_recovery_audit(created_at DESC, event_id DESC);

CREATE TRIGGER agent_task_recovery_audit_block_update
BEFORE UPDATE ON agent_task_recovery_audit
BEGIN
  SELECT RAISE(ABORT, 'Agent task recovery audit is append-only');
END;

CREATE TRIGGER agent_task_recovery_audit_block_delete
BEFORE DELETE ON agent_task_recovery_audit
BEGIN
  SELECT RAISE(ABORT, 'Agent task recovery audit is append-only');
END;
