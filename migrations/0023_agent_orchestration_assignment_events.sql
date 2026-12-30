-- Durable append-only audit evidence for each persisted agent assignment.
-- The trigger makes assignment and its audit event part of the same SQLite transaction.
CREATE TABLE IF NOT EXISTS agent_orchestration_assignment_events (
  event_id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  task_key TEXT NOT NULL,
  assignment_id TEXT NOT NULL UNIQUE
    REFERENCES agent_orchestration_assignments(assignment_id),
  event_sequence INTEGER NOT NULL CHECK (event_sequence > 0),
  event_type TEXT NOT NULL CHECK (event_type = 'assignment_created'),
  agent_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  contract_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(plan_id, event_sequence),
  UNIQUE(plan_id, idempotency_key),
  FOREIGN KEY(plan_id, task_key)
    REFERENCES agent_orchestration_tasks(plan_id, task_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_assignment_events_plan_sequence
  ON agent_orchestration_assignment_events(plan_id, event_sequence);
CREATE INDEX IF NOT EXISTS idx_agent_assignment_events_agent_created
  ON agent_orchestration_assignment_events(agent_id, created_at);
CREATE TRIGGER IF NOT EXISTS trg_agent_assignment_event_after_insert
AFTER INSERT ON agent_orchestration_assignments
BEGIN
  INSERT INTO agent_orchestration_assignment_events (
    event_id, plan_id, task_key, assignment_id, event_sequence,
    event_type, agent_id, actor, reason_code, contract_json, idempotency_key
  )
  VALUES (
    lower(hex(randomblob(16))),
    NEW.plan_id,
    NEW.task_key,
    NEW.assignment_id,
    COALESCE((
      SELECT MAX(event_sequence)
      FROM agent_orchestration_assignment_events
      WHERE plan_id = NEW.plan_id
    ), 0) + 1,
    'assignment_created',
    NEW.agent_id,
    NEW.assigned_by,
    NEW.reason_code,
    NEW.contract_json,
    NEW.idempotency_key
  );
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_assignment_events_no_update
BEFORE UPDATE ON agent_orchestration_assignment_events
BEGIN
  SELECT RAISE(ABORT, 'assignment audit events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_assignment_events_no_delete
BEFORE DELETE ON agent_orchestration_assignment_events
BEGIN
  SELECT RAISE(ABORT, 'assignment audit events are append-only');
END;
