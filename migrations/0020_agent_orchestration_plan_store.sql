-- Persist orchestration plans and their dependency-ordered task snapshots.
-- This migration is additive and does not activate orchestration or task execution.
CREATE TABLE IF NOT EXISTS agent_orchestration_plans (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  schema_version TEXT NOT NULL,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'blocked', 'owner_approval_required', 'cancelled', 'completed')),
  budget_units INTEGER NOT NULL CHECK (budget_units >= 0),
  total_estimated_cost_units INTEGER NOT NULL CHECK (total_estimated_cost_units >= 0),
  deadline_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_plans_status_created
  ON agent_orchestration_plans(status, created_at);
CREATE TABLE IF NOT EXISTS agent_orchestration_tasks (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES agent_orchestration_plans(id) ON DELETE CASCADE,
  task_key TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  capability TEXT NOT NULL,
  dependencies_json TEXT NOT NULL,
  assigned_agent_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('planned', 'blocked', 'owner_approval_required')),
  reason TEXT NOT NULL,
  estimated_cost_units INTEGER NOT NULL CHECK (estimated_cost_units >= 0),
  max_attempts INTEGER NOT NULL CHECK (max_attempts BETWEEN 1 AND 5),
  requires_owner_approval INTEGER NOT NULL DEFAULT 0 CHECK (requires_owner_approval IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(plan_id, task_key),
  UNIQUE(plan_id, ordinal)
);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_tasks_plan_status
  ON agent_orchestration_tasks(plan_id, status, ordinal);
