-- Reject NULL mission-envelope identifiers explicitly.
-- SQLite permits NULL in some non-INTEGER PRIMARY KEY columns, so the
-- mission identity must be guarded independently of its length CHECK.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelopes_id_not_null
BEFORE INSERT ON agent_mission_envelopes
WHEN NEW.mission_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'mission envelope ID is required');
END;
