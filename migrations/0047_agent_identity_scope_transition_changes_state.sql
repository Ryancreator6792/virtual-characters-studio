-- Reject scope audit events that repeat the effective scope state.
-- An absent scope begins ungranted; grant and revoke events must alternate
-- whenever they target the same agent and scope. Real re-grants remain valid.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_scope_transition_changes_state
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type IN ('scope_granted', 'scope_revoked')
 AND COALESCE((
   SELECT event_type
   FROM agent_identity_events
   WHERE agent_id = NEW.agent_id
     AND scope = NEW.scope
     AND event_type IN ('scope_granted', 'scope_revoked')
   ORDER BY event_sequence DESC
   LIMIT 1
 ), 'scope_revoked') = NEW.event_type
BEGIN
  SELECT RAISE(ABORT, 'agent identity scope transition does not change current state');
END;
