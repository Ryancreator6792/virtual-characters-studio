-- Keep role-bound identity events aligned with the canonical role identifier contract.
-- Role IDs start with a lowercase letter and contain only lowercase letters,
-- digits, and underscores, with a maximum length of 96 characters.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_role_format
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type = 'role_bound'
 AND (
   length(NEW.role_id) NOT BETWEEN 2 AND 96
   OR substr(NEW.role_id, 1, 1) NOT GLOB '[a-z]'
   OR NEW.role_id GLOB '*[^a-z0-9_]*'
 )
BEGIN
  SELECT RAISE(ABORT, 'agent identity role format is invalid');
END;
