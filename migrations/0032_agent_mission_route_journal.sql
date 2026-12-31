-- Append-only durable record of bounded, identity-checked mission routes.
-- Route records capture routing admission only; they do not assign or execute work.
CREATE TABLE IF NOT EXISTS agent_mission_route_journal (
  route_id TEXT PRIMARY KEY CHECK (length(route_id) = 36),
  mission_id TEXT NOT NULL CHECK (length(mission_id) BETWEEN 1 AND 128),
  root_mission_id TEXT NOT NULL CHECK (length(root_mission_id) BETWEEN 1 AND 128),
  route_sequence INTEGER NOT NULL CHECK (route_sequence > 0),
  route_type TEXT NOT NULL CHECK (route_type IN (
    'qa_finding_to_senior',
    'senior_to_specialist_fixer',
    'specialist_fixer_result_to_senior',
    'senior_to_qa_reverification',
    'senior_final_result_to_central'
  )),
  task_id TEXT NOT NULL CHECK (length(task_id) BETWEEN 1 AND 128),
  parent_task_id TEXT CHECK (parent_task_id IS NULL OR length(parent_task_id) BETWEEN 1 AND 128),
  source_agent_id TEXT NOT NULL REFERENCES agent_identity_registry(agent_id),
  source_role_id TEXT NOT NULL CHECK (length(source_role_id) BETWEEN 2 AND 96),
  source_role_binding_version INTEGER NOT NULL CHECK (source_role_binding_version > 0),
  target_agent_id TEXT NOT NULL REFERENCES agent_identity_registry(agent_id),
  target_role_id TEXT NOT NULL CHECK (length(target_role_id) BETWEEN 2 AND 96),
  target_role_binding_version INTEGER NOT NULL CHECK (target_role_binding_version > 0),
  finding_id TEXT CHECK (finding_id IS NULL OR length(finding_id) BETWEEN 1 AND 128),
  reviewed_agent_id TEXT CHECK (reviewed_agent_id IS NULL OR length(reviewed_agent_id) BETWEEN 1 AND 96),
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 256),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (source_agent_id != target_agent_id),
  UNIQUE(mission_id, route_sequence),
  UNIQUE(mission_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_mission_route_journal_mission_sequence
  ON agent_mission_route_journal(mission_id, route_sequence);
CREATE INDEX IF NOT EXISTS idx_agent_mission_route_journal_task
  ON agent_mission_route_journal(mission_id, task_id, route_sequence);
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_sequence
BEFORE INSERT ON agent_mission_route_journal
WHEN NEW.route_sequence != COALESCE((
  SELECT MAX(route_sequence) + 1
  FROM agent_mission_route_journal WHERE mission_id = NEW.mission_id
), 1)
BEGIN
  SELECT RAISE(ABORT, 'mission route sequence is not contiguous');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_no_update
BEFORE UPDATE ON agent_mission_route_journal
BEGIN
  SELECT RAISE(ABORT, 'mission route journal is append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_no_delete
BEFORE DELETE ON agent_mission_route_journal
BEGIN
  SELECT RAISE(ABORT, 'mission route journal is append-only');
END;
