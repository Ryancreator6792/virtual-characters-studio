-- Keep initial agent role identifiers aligned with the canonical role contract.
-- Role IDs start with a lowercase letter and contain only lowercase letters,
-- digits, and underscores, with a maximum length of 96 characters.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_registry_initial_role_format
BEFORE INSERT ON agent_identity_registry
WHEN length(NEW.initial_role_id) NOT BETWEEN 2 AND 96
  OR substr(NEW.initial_role_id, 1, 1) NOT GLOB '[a-z]'
  OR NEW.initial_role_id GLOB '*[^a-z0-9_]*'
BEGIN
  SELECT RAISE(ABORT, 'agent identity initial role format is invalid');
END;
