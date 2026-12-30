-- Append-only durable agent assignment records.
-- Assignments are persisted independently from immutable planning snapshots.
-- This migration does not dispatch, execute, or activate any task.
CREATE TABLE IF NOT EXISTS agent_orchestration_assignments (
  assignment_id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  task_key TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  required_tool TEXT NOT NULL,
  required_permission TEXT NOT NULL,
  autonomy_class TEXT NOT NULL CHECK (autonomy_class IN (
    'read_only', 'draft_only', 'bounded_execution', 'review_only', 'approval_gated'
  )),
  contract_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  assigned_by TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(plan_id, task_key),
  UNIQUE(plan_id, idempotency_key),
  FOREIGN KEY(plan_id, task_key)
    REFERENCES agent_orchestration_tasks(plan_id, task_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_assignments_agent_created
  ON agent_orchestration_assignments(agent_id, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_orchestration_assignments_plan_created
  ON agent_orchestration_assignments(plan_id, created_at);
CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_assignments_no_update
BEFORE UPDATE ON agent_orchestration_assignments
BEGIN
  SELECT RAISE(ABORT, 'orchestration assignment records are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_agent_orchestration_assignments_no_delete
BEFORE DELETE ON agent_orchestration_assignments
BEGIN
  SELECT RAISE(ABORT, 'orchestration assignment records are append-only');
END;
