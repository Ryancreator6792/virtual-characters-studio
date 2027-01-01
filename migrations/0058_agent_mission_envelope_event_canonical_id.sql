-- Enforce canonical lowercase UUID identifiers for mission-envelope events.
-- Event identifiers are durable audit references and must have one stable form.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_canonical_id
BEFORE INSERT ON agent_mission_envelope_events
WHEN length(NEW.event_id) != 36
  OR substr(NEW.event_id, 9, 1) != '-'
  OR substr(NEW.event_id, 14, 1) != '-'
  OR substr(NEW.event_id, 19, 1) != '-'
  OR substr(NEW.event_id, 24, 1) != '-'
  OR replace(NEW.event_id, '-', '') GLOB '*[^0-9a-f]*'
  OR substr(NEW.event_id, 15, 1) NOT GLOB '[1-8]'
  OR substr(NEW.event_id, 20, 1) NOT GLOB '[89ab]'
BEGIN
  SELECT RAISE(ABORT, 'mission envelope event ID is not a canonical UUID');
END;
