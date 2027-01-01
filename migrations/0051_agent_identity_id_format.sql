-- Keep registered agent IDs aligned with the canonical identity contract.
-- IDs use the vcs-agent- prefix followed by 1-80 lowercase alphanumeric or
-- hyphen characters; the first suffix character must be alphanumeric.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_registry_agent_id_format
BEFORE INSERT ON agent_identity_registry
WHEN length(NEW.agent_id) NOT BETWEEN 11 AND 90
  OR substr(NEW.agent_id, 1, 10) != 'vcs-agent-'
  OR substr(NEW.agent_id, 11, 1) NOT GLOB '[a-z0-9]'
  OR substr(NEW.agent_id, 12) GLOB '*[^a-z0-9-]*'
BEGIN
  SELECT RAISE(ABORT, 'agent identity ID format is invalid');
END;
