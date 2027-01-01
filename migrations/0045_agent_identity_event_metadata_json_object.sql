-- Keep agent identity audit metadata as valid JSON objects.
-- Reject malformed JSON and valid non-object JSON values before they enter the append-only log.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_events_metadata_json_object
BEFORE INSERT ON agent_identity_events
WHEN CASE
  WHEN json_valid(NEW.metadata_json) THEN json_type(NEW.metadata_json) != 'object'
  ELSE 1
END
BEGIN
  SELECT RAISE(ABORT, 'agent identity event metadata must be a valid JSON object');
END;
