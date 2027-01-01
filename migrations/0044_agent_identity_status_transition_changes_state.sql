-- Reject lifecycle status events that do not change the effective identity status.
-- Identities begin active; later status changes must represent an actual transition.
-- Terminal revoked and retired states remain permanently enforced by migration 0028.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_status_transition_changes_state
BEFORE INSERT ON agent_identity_events
WHEN NEW.event_type = 'status_changed'
 AND COALESCE((
   SELECT status
   FROM agent_identity_events
   WHERE agent_id = NEW.agent_id
     AND event_type = 'status_changed'
   ORDER BY event_sequence DESC
   LIMIT 1
 ), 'active') = NEW.status
BEGIN
  SELECT RAISE(ABORT, 'agent identity status transition does not change current status');
END;
