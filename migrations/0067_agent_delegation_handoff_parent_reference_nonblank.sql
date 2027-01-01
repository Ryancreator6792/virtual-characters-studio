-- Reject whitespace-only populated parent task references in delegation handoffs.
-- NULL remains valid for root-level handoffs without a parent task.

CREATE TRIGGER IF NOT EXISTS trg_agent_delegation_handoff_parent_reference_nonblank
BEFORE INSERT ON agent_delegation_handoff_journal
WHEN NEW.parent_task_id IS NOT NULL
 AND length(trim(NEW.parent_task_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
BEGIN
  SELECT RAISE(ABORT, 'delegation handoff parent task reference must be nonblank');
END;
