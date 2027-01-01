-- Require meaningful attribution for every mission-envelope audit event.
-- Whitespace-only actor and reason values are not valid audit attribution.
-- SQLite trim() defaults to U+0020, so include the ASCII whitespace characters
-- accepted by the durable audit attribution contract.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_attribution_nonblank
BEFORE INSERT ON agent_mission_envelope_events
WHEN length(trim(NEW.actor, ' ' || char(9) || char(10) || char(11) || char(12) || char(13))) = 0
  OR length(trim(NEW.reason_code, ' ' || char(9) || char(10) || char(11) || char(12) || char(13))) = 0
BEGIN
  SELECT RAISE(ABORT, 'mission envelope event actor and reason code must be nonblank');
END;
