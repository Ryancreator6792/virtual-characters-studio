-- Require meaningful attribution for every agent identity audit event.
-- Whitespace-only actor and reason values are not valid audit attribution.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_attribution_nonblank
BEFORE INSERT ON agent_identity_events
WHEN length(trim(NEW.actor)) = 0 OR length(trim(NEW.reason_code)) = 0
BEGIN
  SELECT RAISE(ABORT, 'agent identity event actor and reason code must be nonblank');
END;
