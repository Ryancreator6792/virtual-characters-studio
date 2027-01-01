-- A credential key can be revoked only once.
-- Credential references are immutable, so a revoked key cannot become active again.
-- Repeated revocation events would corrupt the append-only lifecycle history.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_credential_revocation_once
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type = 'credential_key_revoked'
 AND EXISTS (
   SELECT 1
   FROM agent_identity_events
   WHERE agent_id = NEW.agent_id
     AND event_type = 'credential_key_revoked'
     AND credential_key_id = NEW.credential_key_id
 )
BEGIN
  SELECT RAISE(ABORT, 'credential key has already been revoked');
END;
