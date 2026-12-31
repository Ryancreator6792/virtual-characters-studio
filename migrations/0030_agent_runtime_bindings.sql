-- Explicit mapping between permanent VCS identities and existing runtime agent IDs.
-- This schema does not create agents, assign missions, or activate execution.
CREATE TABLE IF NOT EXISTS agent_runtime_bindings (
  agent_id TEXT PRIMARY KEY REFERENCES agent_identity_registry(agent_id),
  runtime_agent_id TEXT NOT NULL UNIQUE CHECK (
    length(runtime_agent_id) BETWEEN 2 AND 64
    AND runtime_agent_id NOT GLOB '*[^a-z0-9_]*'
  ),
  role_id TEXT NOT NULL CHECK (
    length(role_id) BETWEEN 2 AND 96
    AND role_id NOT GLOB '*[^a-z0-9_]*'
  ),
  identity_role_binding_version INTEGER NOT NULL CHECK (
    identity_role_binding_version > 0
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'disabled', 'retired')
  ),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_runtime_bindings_runtime
  ON agent_runtime_bindings(runtime_agent_id, status);

CREATE TRIGGER IF NOT EXISTS trg_agent_runtime_bindings_no_update
BEFORE UPDATE ON agent_runtime_bindings
BEGIN
  SELECT RAISE(ABORT, 'agent runtime bindings are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_runtime_bindings_no_delete
BEFORE DELETE ON agent_runtime_bindings
BEGIN
  SELECT RAISE(ABORT, 'agent runtime bindings cannot be deleted or recycled');
END;
