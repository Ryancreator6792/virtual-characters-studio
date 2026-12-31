-- Durable Central Intelligence agent identity registry.
-- Identity rows and credential references are permanent. Lifecycle, role, and
-- scope changes are recorded as append-only events. This migration only
-- creates schema; it does not apply itself or activate agent execution.

CREATE TABLE IF NOT EXISTS agent_identity_registry (
  agent_id TEXT PRIMARY KEY CHECK (
    length(agent_id) BETWEEN 10 AND 96
    AND agent_id GLOB 'vcs-agent-*'
    AND agent_id NOT GLOB '*[^a-z0-9-]*'
  ),
  initial_role_id TEXT NOT NULL CHECK (
    length(initial_role_id) BETWEEN 2 AND 96
    AND initial_role_id NOT GLOB '*[^a-z0-9_]*'
  ),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128)
);

CREATE TABLE IF NOT EXISTS agent_identity_credentials (
  credential_key_id TEXT PRIMARY KEY CHECK (
    length(credential_key_id) BETWEEN 1 AND 128
    AND credential_key_id NOT GLOB '*[^a-zA-Z0-9._:-]*'
  ),
  agent_id TEXT NOT NULL REFERENCES agent_identity_registry(agent_id),
  algorithm TEXT NOT NULL CHECK (algorithm = 'RS256'),
  public_key_fingerprint TEXT NOT NULL CHECK (
    length(public_key_fingerprint) = 64
    AND public_key_fingerprint NOT GLOB '*[^0-9a-f]*'
  ),
  registered_at TEXT NOT NULL,
  registered_by TEXT NOT NULL CHECK (length(registered_by) BETWEEN 1 AND 128),
  UNIQUE(agent_id, credential_key_id)
);

CREATE INDEX IF NOT EXISTS idx_agent_identity_credentials_agent
  ON agent_identity_credentials(agent_id, registered_at);

CREATE TABLE IF NOT EXISTS agent_identity_events (
  event_id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agent_identity_registry(agent_id),
  event_sequence INTEGER NOT NULL CHECK (event_sequence > 0),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'role_bound', 'status_changed', 'credential_key_revoked',
    'scope_granted', 'scope_revoked'
  )),
  role_id TEXT,
  role_binding_version INTEGER,
  status TEXT CHECK (status IS NULL OR status IN ('active', 'disabled', 'revoked', 'retired')),
  credential_key_id TEXT,
  scope TEXT,
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 128),
  reason_code TEXT NOT NULL CHECK (length(reason_code) BETWEEN 1 AND 128),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  UNIQUE(agent_id, event_sequence),
  CHECK (
    (event_type = 'role_bound' AND role_id IS NOT NULL
      AND role_binding_version IS NOT NULL AND role_binding_version > 1
      AND status IS NULL AND credential_key_id IS NULL AND scope IS NULL)
    OR
    (event_type = 'status_changed' AND status IS NOT NULL
      AND role_id IS NULL AND role_binding_version IS NULL
      AND credential_key_id IS NULL AND scope IS NULL)
    OR
    (event_type = 'credential_key_revoked' AND credential_key_id IS NOT NULL
      AND role_id IS NULL AND role_binding_version IS NULL
      AND status IS NULL AND scope IS NULL)
    OR
    (event_type IN ('scope_granted', 'scope_revoked') AND scope IS NOT NULL
      AND role_id IS NULL AND role_binding_version IS NULL
      AND status IS NULL AND credential_key_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_agent_identity_events_agent_sequence
  ON agent_identity_events(agent_id, event_sequence);

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_registry_no_update
BEFORE UPDATE ON agent_identity_registry
BEGIN
  SELECT RAISE(ABORT, 'agent identity records are permanent and immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_registry_no_delete
BEFORE DELETE ON agent_identity_registry
BEGIN
  SELECT RAISE(ABORT, 'agent identity records cannot be deleted or recycled');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_credentials_no_update
BEFORE UPDATE ON agent_identity_credentials
BEGIN
  SELECT RAISE(ABORT, 'agent identity credential references are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_credentials_no_delete
BEFORE DELETE ON agent_identity_credentials
BEGIN
  SELECT RAISE(ABORT, 'agent identity credential references cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_sequence
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_sequence != COALESCE((
  SELECT MAX(event_sequence) + 1
  FROM agent_identity_events WHERE agent_id = NEW.agent_id
), 1)
BEGIN
  SELECT RAISE(ABORT, 'agent identity event sequence is not contiguous');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_role_version
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type = 'role_bound'
 AND NEW.role_binding_version != COALESCE((
   SELECT MAX(role_binding_version) + 1
   FROM agent_identity_events
   WHERE agent_id = NEW.agent_id AND event_type = 'role_bound'
 ), 2)
BEGIN
  SELECT RAISE(ABORT, 'agent identity role binding version is not sequential');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_credential_owner
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type = 'credential_key_revoked'
 AND NOT EXISTS (
   SELECT 1 FROM agent_identity_credentials
   WHERE credential_key_id = NEW.credential_key_id
     AND agent_id = NEW.agent_id
 )
BEGIN
  SELECT RAISE(ABORT, 'credential key does not belong to agent identity');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_terminal_status
BEFORE INSERT ON agent_identity_events
WHEN EXISTS (
  SELECT 1 FROM agent_identity_events
  WHERE agent_id = NEW.agent_id
    AND event_type = 'status_changed'
    AND status IN ('revoked', 'retired')
)
BEGIN
  SELECT RAISE(ABORT, 'revoked or retired agent identity is terminal');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_no_update
BEFORE UPDATE ON agent_identity_events
BEGIN
  SELECT RAISE(ABORT, 'agent identity events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_no_delete
BEFORE DELETE ON agent_identity_events
BEGIN
  SELECT RAISE(ABORT, 'agent identity events are append-only');
END;
