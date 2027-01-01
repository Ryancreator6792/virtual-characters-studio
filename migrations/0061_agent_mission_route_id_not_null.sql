-- Reject NULL mission-route identifiers explicitly.
-- SQLite permits NULL in some non-INTEGER PRIMARY KEY columns; route identity
-- must be guarded independently of the route identifier length CHECK.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_id_not_null
BEFORE INSERT ON agent_mission_route_journal
WHEN NEW.route_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'mission route ID is required');
END;
