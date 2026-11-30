
-- Migration 0003
-- Allow one request to reserve multiple budget scopes.
-- Preserve all existing reservation records.

CREATE TABLE ai_budget_reservations_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  budget_id INTEGER NOT NULL,

  request_key TEXT NOT NULL,

  task_id INTEGER,
  project_id INTEGER,
  character_id INTEGER,

  reserved_amount_usd REAL NOT NULL
    CHECK (reserved_amount_usd >= 0),

  actual_cost_usd REAL
    CHECK (actual_cost_usd IS NULL OR actual_cost_usd >= 0),

  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'completed', 'released')),

  created_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),

  updated_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),

  FOREIGN KEY (budget_id)
    REFERENCES ai_budgets(id),

  UNIQUE (budget_id, request_key)
);

-- Copy all existing records without changing their IDs.
INSERT INTO ai_budget_reservations_new (
  id,
  budget_id,
  request_key,
  task_id,
  project_id,
  character_id,
  reserved_amount_usd,
  actual_cost_usd,
  status,
  created_at,
  updated_at
)
SELECT
  id,
  budget_id,
  request_key,
  task_id,
  project_id,
  character_id,
  reserved_amount_usd,
  actual_cost_usd,
  status,
  created_at,
  updated_at
FROM ai_budget_reservations;

-- Replace the old table.
DROP TABLE ai_budget_reservations;

ALTER TABLE ai_budget_reservations_new
RENAME TO ai_budget_reservations;

-- Restore indexes.
CREATE INDEX IF NOT EXISTS
idx_ai_budget_reservations_budget_created
ON ai_budget_reservations(budget_id, created_at);

CREATE INDEX IF NOT EXISTS
idx_ai_budget_reservations_status
ON ai_budget_reservations(status);

CREATE INDEX IF NOT EXISTS
idx_ai_budget_reservations_project
ON ai_budget_reservations(project_id);

CREATE INDEX IF NOT EXISTS
idx_ai_budget_reservations_character
ON ai_budget_reservations(character_id);
