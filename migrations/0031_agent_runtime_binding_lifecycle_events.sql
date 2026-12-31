-- Append-only lifecycle history for permanent runtime bindings.
-- This migration creates schema only; it does not apply itself or activate execution.

CREATE TABLE IF NOT EXISTS agent_runtime_binding_events (
  event_id TEXT PRIMARY KEY CHECK (length(event_id) BETWEEN 1 AND 128),
  agent_id TEXT NOT NULL REFERENCES agent_runtime_bindings(agent_id),
  event_sequence INTEGER NOT NULL CHECK (event_sequence > 0),
  event_type TEXT NOT NULL CHECK (event_type = 'status_changed'),
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled', 'retired')),
  actor TEXT NOT NULL CHECK (
    length(actor) BETWEEN 1 AND 128
    AND actor = trim(actor)
  ),
  reason_code TEXT NOT NULL CHECK (
    length(reason_code) BETWEEN 1 AND 128
    AND reason_code = trim(reason_code)
  ),
  created_at TEXT NOT NULL,
  UNIQUE(agent_id, event_sequence)
);

CREATE INDEX IF NOT EXISTS idx_agent_runtime_binding_events_sequence
  ON agent_runtime_binding_events(agent_id, event_sequence);

CREATE TRIGGER IF NOT EXISTS trg_agent_runtime_binding_events_sequence
BEFORE INSERT ON agent_runtime_binding_events
WHEN NEW.event_sequence != COALESCE((
  SELECT MAX(event_sequence) + 1
  FROM agent_runtime_binding_events WHERE agent_id = NEW.agent_id
), 1)
BEGIN
  SELECT RAISE(ABORT, 'runtime binding event sequence is not contiguous');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_runtime_binding_events_transition
BEFORE INSERT ON agent_runtime_binding_events
WHEN
  NEW.status = COALESCE((
    SELECT status FROM agent_runtime_binding_events
    WHERE agent_id = NEW.agent_id
    ORDER BY event_sequence DESC LIMIT 1
  ), (
    SELECT status FROM agent_runtime_bindings WHERE agent_id = NEW.agent_id
  ))
  OR EXISTS (
    SELECT 1 FROM agent_runtime_binding_events
    WHERE agent_id = NEW.agent_id AND status = 'retired'
  )
  OR (
    NEW.status = 'active'
    AND COALESCE((
      SELECT status FROM agent_runtime_binding_events
      WHERE agent_id = NEW.agent_id
      ORDER BY event_sequence DESC LIMIT 1
    ), (
      SELECT status FROM agent_runtime_bindings WHERE agent_id = NEW.agent_id
    )) != 'disabled'
  )
BEGIN
  SELECT RAISE(ABORT, 'runtime binding lifecycle transition is invalid');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_runtime_binding_events_no_update
BEFORE UPDATE ON agent_runtime_binding_events
BEGIN
  SELECT RAISE(ABORT, 'runtime binding lifecycle events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_runtime_binding_events_no_delete
BEFORE DELETE ON agent_runtime_binding_events
BEGIN
  SELECT RAISE(ABORT, 'runtime binding lifecycle events are append-only');
END;
