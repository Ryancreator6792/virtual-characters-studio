-- Reject NULL mission-envelope event identifiers explicitly.
-- SQLite permits NULL in some non-INTEGER PRIMARY KEY columns; CHECK and
-- trigger expressions must therefore guard NULL before UUID validation.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_id_not_null
BEFORE INSERT ON agent_mission_envelope_events
WHEN NEW.event_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'mission envelope event ID is required');
END;
