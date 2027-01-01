-- Keep agent identity scope identifiers aligned with the mission scope contract.
-- Scope IDs use a lowercase namespace-friendly alphabet and cannot contain
-- whitespace, control characters, or unsupported punctuation.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_scope_format
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type IN ('scope_granted', 'scope_revoked')
 AND (
   length(NEW.scope) NOT BETWEEN 1 AND 128
   OR substr(NEW.scope, 1, 1) NOT GLOB '[a-z]'
   OR NEW.scope GLOB '*[^a-z0-9:_-]*'
 )
BEGIN
  SELECT RAISE(ABORT, 'agent identity scope format is invalid');
END;
