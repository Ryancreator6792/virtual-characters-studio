-- Bind durable orchestration assignments and their audit events to an explicit
-- organizational delegator role and the target agent's registered role.
-- Existing rows remain unbound (NULL) and therefore fail closed at admission.
ALTER TABLE agent_orchestration_assignments
  ADD COLUMN delegator_role_id TEXT;
ALTER TABLE agent_orchestration_assignments
  ADD COLUMN target_role_id TEXT;

ALTER TABLE agent_orchestration_assignment_events
  ADD COLUMN delegator_role_id TEXT;
ALTER TABLE agent_orchestration_assignment_events
  ADD COLUMN target_role_id TEXT;

CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_assignment_role_binding_required
BEFORE INSERT ON agent_orchestration_assignments
WHEN NOT (
  NEW.delegator_role_id = 'senior_engineering_agent'
  AND (
    (NEW.agent_id = 'technology_operator' AND NEW.target_role_id = 'debugging_agent')
    OR (NEW.agent_id = 'quality_reviewer' AND NEW.target_role_id = 'qa_test_agent')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'orchestration assignment role delegation is not allowed');
END;

DROP TRIGGER IF EXISTS trg_agent_assignment_event_after_insert;
CREATE TRIGGER trg_agent_assignment_event_after_insert
AFTER INSERT ON agent_orchestration_assignments
BEGIN
  INSERT INTO agent_orchestration_assignment_events (
    event_id, plan_id, task_key, assignment_id, event_sequence,
    event_type, agent_id, actor, reason_code, contract_json, idempotency_key,
    delegator_role_id, target_role_id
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
    NEW.idempotency_key,
    NEW.delegator_role_id,
    NEW.target_role_id
  );
END;
