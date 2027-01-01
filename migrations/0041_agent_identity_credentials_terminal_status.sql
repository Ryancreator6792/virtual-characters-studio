-- Prevent credential registration after an identity reaches a terminal lifecycle state.
-- Credential rotation remains allowed for active or disabled identities.
-- Revoked and retired identities are permanent tombstones.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_credentials_terminal_status
BEFORE INSERT ON agent_identity_credentials
WHEN EXISTS (
  SELECT 1
  FROM agent_identity_events
  WHERE agent_id = NEW.agent_id
    AND event_type = 'status_changed'
    AND status IN ('revoked', 'retired')
)
BEGIN
  SELECT RAISE(ABORT, 'terminal revoked or retired agent identity cannot register credentials');
END;
