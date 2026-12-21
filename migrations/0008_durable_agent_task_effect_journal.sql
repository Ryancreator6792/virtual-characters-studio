-- Stage B2: durable, idempotent journal for external side effects.
-- Additive only. No runtime caller, provider activation, Queue activation, or Production migration.

CREATE TABLE agent_task_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  operation_key TEXT NOT NULL
    CHECK (length(operation_key) BETWEEN 1 AND 256),
  operation_type TEXT NOT NULL
    CHECK (length(operation_type) BETWEEN 1 AND 80),
  request_fingerprint TEXT NOT NULL
    CHECK (
      length(request_fingerprint) = 64
      AND request_fingerprint NOT GLOB '*[^0-9a-f]*'
    ),
  provider TEXT
    CHECK (provider IS NULL OR length(provider) BETWEEN 1 AND 80),
  provider_operation_id TEXT
    CHECK (provider_operation_id IS NULL OR length(provider_operation_id) <= 256),
  -- Immutable generation that first prepared this logical operation.
  attempt_generation INTEGER NOT NULL
    CHECK (attempt_generation >= 1),
  -- Most recent lease generation allowed to advance this effect record.
  last_lease_generation INTEGER NOT NULL
    CHECK (last_lease_generation >= attempt_generation),
  state TEXT NOT NULL DEFAULT 'prepared'
    CHECK (state IN (
      'prepared', 'dispatching', 'applied', 'not_applied',
      'unknown', 'reconciled_applied', 'reconciled_not_applied'
    )),
  correlation_id TEXT
    CHECK (correlation_id IS NULL OR length(correlation_id) <= 128),
  error_class TEXT
    CHECK (error_class IS NULL OR length(error_class) <= 80),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE (task_id, operation_key)
);

CREATE INDEX idx_agent_task_effects_task_state
ON agent_task_effects(task_id, state, created_at);

CREATE TABLE agent_task_effect_events (
  event_id TEXT PRIMARY KEY NOT NULL
    CHECK (length(event_id) = 32),
  effect_id INTEGER NOT NULL
    REFERENCES agent_task_effects(id) ON DELETE RESTRICT,
  task_id INTEGER NOT NULL
    REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL
    CHECK (length(event_type) BETWEEN 1 AND 96),
  from_state TEXT
    CHECK (from_state IS NULL OR from_state IN (
      'prepared', 'dispatching', 'applied', 'not_applied',
      'unknown', 'reconciled_applied', 'reconciled_not_applied'
    )),
  to_state TEXT NOT NULL
    CHECK (to_state IN (
      'prepared', 'dispatching', 'applied', 'not_applied',
      'unknown', 'reconciled_applied', 'reconciled_not_applied'
    )),
  attempt_generation INTEGER NOT NULL CHECK (attempt_generation >= 1),
  correlation_id TEXT
    CHECK (correlation_id IS NULL OR length(correlation_id) <= 128),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_agent_task_effect_events_task_created
ON agent_task_effect_events(task_id, created_at, event_id);

CREATE TRIGGER agent_task_effects_identity_immutable
BEFORE UPDATE OF task_id, operation_key, operation_type, request_fingerprint,
  attempt_generation, correlation_id, created_at
ON agent_task_effects
BEGIN
  SELECT RAISE(ABORT, 'Agent task effect identity is immutable');
END;

CREATE TRIGGER agent_task_effects_valid_transition
BEFORE UPDATE OF state ON agent_task_effects
WHEN OLD.state <> NEW.state
BEGIN
  SELECT CASE
    WHEN NOT (
      (OLD.state = 'prepared' AND NEW.state IN ('dispatching', 'not_applied'))
      OR (OLD.state = 'dispatching' AND NEW.state IN ('applied', 'not_applied', 'unknown'))
      OR (OLD.state = 'unknown' AND NEW.state IN ('reconciled_applied', 'reconciled_not_applied'))
    )
    THEN RAISE(ABORT, 'Invalid agent task effect state transition')
  END;
END;

CREATE TRIGGER agent_task_effects_append_insert_event
AFTER INSERT ON agent_task_effects
BEGIN
  INSERT INTO agent_task_effect_events (
    event_id, effect_id, task_id, event_type, from_state, to_state,
    attempt_generation, correlation_id, created_at
  ) VALUES (
    lower(hex(randomblob(16))), NEW.id, NEW.task_id, 'effect.prepared',
    NULL, NEW.state, NEW.last_lease_generation, NEW.correlation_id, NEW.created_at
  );
END;

CREATE TRIGGER agent_task_effects_append_transition_event
AFTER UPDATE OF state ON agent_task_effects
WHEN OLD.state <> NEW.state
BEGIN
  INSERT INTO agent_task_effect_events (
    event_id, effect_id, task_id, event_type, from_state, to_state,
    attempt_generation, correlation_id, created_at
  ) VALUES (
    lower(hex(randomblob(16))), NEW.id, NEW.task_id,
    'effect.' || NEW.state, OLD.state, NEW.state,
    NEW.last_lease_generation, NEW.correlation_id, NEW.updated_at
  );
END;

CREATE TRIGGER agent_task_effect_events_block_update
BEFORE UPDATE ON agent_task_effect_events
BEGIN
  SELECT RAISE(ABORT, 'Agent task effect events are append-only');
END;

CREATE TRIGGER agent_task_effect_events_block_delete
BEFORE DELETE ON agent_task_effect_events
BEGIN
  SELECT RAISE(ABORT, 'Agent task effect events are append-only');
END;
