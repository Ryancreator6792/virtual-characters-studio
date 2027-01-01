-- Reject whitespace-only task, finding, and idempotency references in mission routes.
-- Optional finding references remain nullable; populated references must be meaningful.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_reference_nonblank
BEFORE INSERT ON agent_mission_route_journal
WHEN length(trim(NEW.task_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
  OR (
    NEW.finding_id IS NOT NULL
    AND length(trim(NEW.finding_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
  )
  OR length(trim(NEW.idempotency_key, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
BEGIN
  SELECT RAISE(ABORT, 'mission route reference fields must be nonblank');
END;
