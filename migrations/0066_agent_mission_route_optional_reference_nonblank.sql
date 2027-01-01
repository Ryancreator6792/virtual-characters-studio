-- Reject whitespace-only values for optional mission-route references.
-- NULL remains valid when no parent task or independent reviewer is recorded.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_optional_reference_nonblank
BEFORE INSERT ON agent_mission_route_journal
WHEN (NEW.parent_task_id IS NOT NULL
      AND length(trim(NEW.parent_task_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0)
  OR (NEW.reviewed_agent_id IS NOT NULL
      AND length(trim(NEW.reviewed_agent_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0)
BEGIN
  SELECT RAISE(ABORT, 'mission route optional reference fields must be nonblank');
END;
