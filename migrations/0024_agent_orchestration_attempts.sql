-- Durable, fenced execution claims. This migration does not dispatch or execute work.
CREATE TABLE IF NOT EXISTS agent_orchestration_attempts (
  attempt_id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  task_key TEXT NOT NULL,
  assignment_id TEXT NOT NULL REFERENCES agent_orchestration_assignments(assignment_id),
  agent_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 5),
  idempotency_key TEXT NOT NULL,
  admission_event_version INTEGER NOT NULL CHECK (admission_event_version >= 0),
  lease_token TEXT NOT NULL,
  lease_generation INTEGER NOT NULL CHECK (lease_generation > 0),
  lease_expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('claimed', 'running', 'completed', 'failed', 'cancelled', 'lease_expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(plan_id, task_key, attempt_number),
  UNIQUE(plan_id, idempotency_key),
  FOREIGN KEY(plan_id, task_key)
    REFERENCES agent_orchestration_tasks(plan_id, task_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_orchestration_attempts_one_active
  ON agent_orchestration_attempts(plan_id, task_key)
  WHERE status IN ('claimed', 'running');
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_attempts_plan_task
  ON agent_orchestration_attempts(plan_id, task_key, attempt_number);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_attempts_lease
  ON agent_orchestration_attempts(status, lease_expires_at);
