-- Append-only orchestration lifecycle and progress evidence.
-- This migration does not activate task execution or update immutable plan snapshots.
CREATE TABLE IF NOT EXISTS agent_orchestration_events (
  event_id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES agent_orchestration_plans(id) ON DELETE CASCADE,
  task_key TEXT,
  event_sequence INTEGER NOT NULL CHECK (event_sequence > 0),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'plan_status_changed', 'task_status_changed', 'progress_note'
  )),
  status TEXT CHECK (status IS NULL OR status IN (
    'planned', 'running', 'blocked', 'owner_approval_required',
    'completed', 'failed', 'cancelled'
  )),
  actor TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(plan_id, event_sequence),
  UNIQUE(plan_id, idempotency_key),
  CHECK (
    (event_type = 'plan_status_changed' AND task_key IS NULL AND status IS NOT NULL) OR
    (event_type = 'task_status_changed' AND task_key IS NOT NULL AND status IS NOT NULL) OR
    (event_type = 'progress_note' AND status IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_events_plan_sequence
  ON agent_orchestration_events(plan_id, event_sequence);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_events_task_sequence
  ON agent_orchestration_events(plan_id, task_key, event_sequence);
