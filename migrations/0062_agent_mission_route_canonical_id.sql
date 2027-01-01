-- Enforce canonical lowercase UUID identifiers for durable mission routes.
-- Route identifiers are durable audit references and must have one stable form.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_canonical_id
BEFORE INSERT ON agent_mission_route_journal
WHEN NEW.route_id IS NOT NULL
  AND (
    length(NEW.route_id) != 36
    OR substr(NEW.route_id, 9, 1) != '-'
    OR substr(NEW.route_id, 14, 1) != '-'
    OR substr(NEW.route_id, 19, 1) != '-'
    OR substr(NEW.route_id, 24, 1) != '-'
    OR replace(NEW.route_id, '-', '') GLOB '*[^0-9a-f]*'
    OR substr(NEW.route_id, 15, 1) NOT GLOB '[1-8]'
    OR substr(NEW.route_id, 20, 1) NOT GLOB '[89ab]'
  )
BEGIN
  SELECT RAISE(ABORT, 'mission route ID is not a canonical UUID');
END;
