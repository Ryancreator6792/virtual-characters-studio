-- Durable Central Intelligence mission-envelope registry.
-- This schema records bounded mission authorization; it does not execute work.
CREATE TABLE IF NOT EXISTS agent_mission_envelopes (
  mission_id TEXT PRIMARY KEY CHECK (length(mission_id) BETWEEN 1 AND 128),
  root_mission_id TEXT NOT NULL CHECK (length(root_mission_id) BETWEEN 1 AND 128),
  expires_at INTEGER NOT NULL CHECK (expires_at > 0),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128)
);

CREATE TABLE IF NOT EXISTS agent_mission_envelope_events (
  event_id TEXT PRIMARY KEY CHECK (length(event_id) = 36),
  mission_id TEXT NOT NULL REFERENCES agent_mission_envelopes(mission_id),
  event_sequence INTEGER NOT NULL CHECK (event_sequence > 0),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'mission_activated', 'mission_completed', 'mission_revoked',
    'agent_authorized', 'agent_unauthorized',
    'scope_granted', 'scope_revoked'
  )),
  agent_id TEXT,
  scope TEXT,
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 128),
  reason_code TEXT NOT NULL CHECK (length(reason_code) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL,
  UNIQUE(mission_id, event_sequence),
  CHECK (
    (event_type IN ('mission_activated', 'mission_completed', 'mission_revoked')
      AND agent_id IS NULL AND scope IS NULL)
    OR
    (event_type IN ('agent_authorized', 'agent_unauthorized')
      AND agent_id IS NOT NULL AND scope IS NULL)
    OR
    (event_type IN ('scope_granted', 'scope_revoked')
      AND agent_id IS NULL AND scope IS NOT NULL)
  ),
  CHECK (agent_id IS NULL OR (
    length(agent_id) BETWEEN 10 AND 96
    AND agent_id GLOB 'vcs-agent-*'
    AND agent_id NOT GLOB '*[^a-z0-9-]*'
  )),
  CHECK (scope IS NULL OR (
    length(scope) BETWEEN 1 AND 128
    AND scope NOT GLOB '*[^a-z0-9:_-]*'
  ))
);

CREATE INDEX IF NOT EXISTS idx_agent_mission_envelopes_expiry
  ON agent_mission_envelopes(expires_at, mission_id);
CREATE INDEX IF NOT EXISTS idx_agent_mission_envelope_events_sequence
  ON agent_mission_envelope_events(mission_id, event_sequence);

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelopes_no_update
BEFORE UPDATE ON agent_mission_envelopes
BEGIN
  SELECT RAISE(ABORT, 'mission envelope identity is immutable');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelopes_no_delete
BEFORE DELETE ON agent_mission_envelopes
BEGIN
  SELECT RAISE(ABORT, 'mission envelope identity cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_sequence
BEFORE INSERT ON agent_mission_envelope_events
WHEN NEW.event_sequence != COALESCE((
  SELECT MAX(event_sequence) + 1
  FROM agent_mission_envelope_events WHERE mission_id = NEW.mission_id
), 1)
OR (NEW.event_sequence = 1 AND NEW.event_type != 'mission_activated')
OR (NEW.event_sequence > 1 AND NEW.event_type = 'mission_activated')
BEGIN
  SELECT RAISE(ABORT, 'mission envelope event sequence or activation is invalid');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_active_only
BEFORE INSERT ON agent_mission_envelope_events
WHEN NEW.event_sequence > 1 AND NOT EXISTS (
  SELECT 1 FROM agent_mission_envelope_events
  WHERE mission_id = NEW.mission_id
    AND event_type = 'mission_activated'
)
BEGIN
  SELECT RAISE(ABORT, 'mission envelope must be activated before changes');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_terminal
BEFORE INSERT ON agent_mission_envelope_events
WHEN EXISTS (
  SELECT 1 FROM agent_mission_envelope_events
  WHERE mission_id = NEW.mission_id
    AND event_type IN ('mission_completed', 'mission_revoked')
)
BEGIN
  SELECT RAISE(ABORT, 'mission envelope is terminal');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_no_update
BEFORE UPDATE ON agent_mission_envelope_events
BEGIN
  SELECT RAISE(ABORT, 'mission envelope events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_envelope_events_no_delete
BEFORE DELETE ON agent_mission_envelope_events
BEGIN
  SELECT RAISE(ABORT, 'mission envelope events are append-only');
END;
