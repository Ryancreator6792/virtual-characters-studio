-- Reject whitespace-only mission envelope identifiers and root references.
-- The mission and root mission identifiers are immutable authorization references.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelopes_reference_nonblank
BEFORE INSERT ON agent_mission_envelopes
WHEN length(trim(NEW.mission_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
  OR length(trim(NEW.root_mission_id, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
BEGIN
  SELECT RAISE(ABORT, 'mission envelope reference fields must be nonblank');
END;
