-- Require meaningful attribution for every agent identity audit event.
-- Whitespace-only actor and reason values are not valid audit attribution.
-- SQLite trim() defaults to removing only U+0020, so explicitly include the
-- ASCII whitespace characters accepted by the audit attribution contract.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_attribution_nonblank
BEFORE INSERT ON agent_identity_events
WHEN length(trim(NEW.actor, ' ' || char(9) || char(10) || char(11) || char(12) || char(13))) = 0
  OR length(trim(NEW.reason_code, ' ' || char(9) || char(10) || char(11) || char(12) || char(13))) = 0
BEGIN
  SELECT RAISE(ABORT, 'agent identity event actor and reason code must be nonblank');
END;
