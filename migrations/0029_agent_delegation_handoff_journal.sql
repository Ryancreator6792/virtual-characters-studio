-- Durable append-only record of authenticated, bounded internal delegation.
-- A journal row records admission only; it does not assign or execute a task.
CREATE TABLE IF NOT EXISTS agent_delegation_handoff_journal (
  handoff_id TEXT PRIMARY KEY CHECK (
    length(handoff_id) = 36
  ),
  mission_id TEXT NOT NULL CHECK (length(mission_id) BETWEEN 1 AND 128),
  root_mission_id TEXT NOT NULL CHECK (length(root_mission_id) BETWEEN 1 AND 128),
  parent_task_id TEXT CHECK (
    parent_task_id IS NULL OR length(parent_task_id) BETWEEN 1 AND 96
  ),
  delegator_agent_id TEXT NOT NULL REFERENCES agent_identity_registry(agent_id),
  delegator_role_id TEXT NOT NULL CHECK (length(delegator_role_id) BETWEEN 2 AND 96),
  delegator_role_binding_version INTEGER NOT NULL CHECK (delegator_role_binding_version > 0),
  target_agent_id TEXT NOT NULL REFERENCES agent_identity_registry(agent_id),
  target_role_id TEXT NOT NULL CHECK (length(target_role_id) BETWEEN 2 AND 96),
  delegator_scope TEXT NOT NULL CHECK (length(delegator_scope) BETWEEN 1 AND 128),
  target_scope TEXT NOT NULL CHECK (length(target_scope) BETWEEN 1 AND 128),
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 256),
  reason_code TEXT NOT NULL CHECK (length(reason_code) BETWEEN 1 AND 128),
  state TEXT NOT NULL DEFAULT 'admitted' CHECK (state = 'admitted'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (delegator_agent_id != target_agent_id),
  UNIQUE(mission_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_agent_delegation_journal_mission_created
  ON agent_delegation_handoff_journal(mission_id, created_at, handoff_id);
CREATE INDEX IF NOT EXISTS idx_agent_delegation_journal_target_created
  ON agent_delegation_handoff_journal(target_agent_id, created_at);

CREATE TRIGGER IF NOT EXISTS trg_agent_delegation_journal_no_update
BEFORE UPDATE ON agent_delegation_handoff_journal
BEGIN
  SELECT RAISE(ABORT, 'delegation handoff journal is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_delegation_journal_no_delete
BEFORE DELETE ON agent_delegation_handoff_journal
BEGIN
  SELECT RAISE(ABORT, 'delegation handoff journal is append-only');
END;
