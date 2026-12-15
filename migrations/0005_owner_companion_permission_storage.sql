-- Owner Companion permission state and append-only audit history.
-- Missing grant rows are interpreted as disabled by the server-side policy.
-- This migration creates storage only; it does not enable any permission.

CREATE TABLE IF NOT EXISTS owner_companion_permission_grants (
  owner_id TEXT NOT NULL DEFAULT 'owner'
    CHECK (owner_id = 'owner'),

  capability TEXT NOT NULL
    CHECK (capability IN (
      'project_metadata_write',
      'character_profile_write',
      'content_draft_write',
      'agent_task_create',
      'agent_configuration_write',
      'publishing_execute',
      'budget_configuration_write',
      'security_configuration_write',
      'production_change',
      'customer_data_write'
    )),

  enabled INTEGER NOT NULL DEFAULT 0
    CHECK (enabled IN (0, 1)),

  revision INTEGER NOT NULL DEFAULT 1
    CHECK (revision >= 1),

  updated_by TEXT NOT NULL DEFAULT 'owner'
    CHECK (updated_by = 'owner'),

  updated_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),

  PRIMARY KEY (owner_id, capability)
);

CREATE INDEX IF NOT EXISTS
idx_owner_companion_permission_grants_updated
ON owner_companion_permission_grants (updated_at DESC);

CREATE TABLE IF NOT EXISTS owner_companion_audit_log (
  event_id TEXT PRIMARY KEY NOT NULL
    CHECK (length(event_id) BETWEEN 16 AND 128),

  actor_id TEXT NOT NULL
    CHECK (actor_id = 'owner'),

  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'permission_changed',
      'permission_revoked',
      'approval_requested',
      'approval_decided',
      'action_attempted'
    )),

  capability TEXT
    CHECK (
      capability IS NULL OR capability IN (
        'project_metadata_write',
        'character_profile_write',
        'content_draft_write',
        'agent_task_create',
        'agent_configuration_write',
        'publishing_execute',
        'budget_configuration_write',
        'security_configuration_write',
        'production_change',
        'customer_data_write'
      )
    ),

  previous_enabled INTEGER
    CHECK (previous_enabled IS NULL OR previous_enabled IN (0, 1)),

  new_enabled INTEGER
    CHECK (new_enabled IS NULL OR new_enabled IN (0, 1)),

  target_type TEXT
    CHECK (target_type IS NULL OR length(target_type) <= 128),

  target_id TEXT
    CHECK (target_id IS NULL OR length(target_id) <= 256),

  parameter_summary_json TEXT
    CHECK (
      parameter_summary_json IS NULL OR
      length(parameter_summary_json) <= 4000
    ),

  approval_id TEXT
    CHECK (approval_id IS NULL OR length(approval_id) <= 128),

  approval_expires_at TEXT,

  outcome TEXT NOT NULL
    CHECK (outcome IN (
      'allowed',
      'denied',
      'approved',
      'rejected',
      'executed',
      'failed',
      'revoked'
    )),

  correlation_id TEXT
    CHECK (correlation_id IS NULL OR length(correlation_id) <= 128),

  source_route TEXT
    CHECK (source_route IS NULL OR length(source_route) <= 256),

  created_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS
idx_owner_companion_audit_log_created
ON owner_companion_audit_log (created_at DESC);

CREATE INDEX IF NOT EXISTS
idx_owner_companion_audit_log_capability
ON owner_companion_audit_log (capability, created_at DESC);

CREATE INDEX IF NOT EXISTS
idx_owner_companion_audit_log_correlation
ON owner_companion_audit_log (correlation_id)
WHERE correlation_id IS NOT NULL;

-- Audit events are append-only. Corrections must be recorded as new events.
CREATE TRIGGER IF NOT EXISTS
owner_companion_audit_log_block_update
BEFORE UPDATE ON owner_companion_audit_log
BEGIN
  SELECT RAISE(ABORT, 'Owner Companion audit log is append-only');
END;

CREATE TRIGGER IF NOT EXISTS
owner_companion_audit_log_block_delete
BEFORE DELETE ON owner_companion_audit_log
BEGIN
  SELECT RAISE(ABORT, 'Owner Companion audit log is append-only');
END;
