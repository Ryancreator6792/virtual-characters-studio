
CREATE TABLE IF NOT EXISTS ai_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  scope_type TEXT NOT NULL
    CHECK (scope_type IN ('global', 'project', 'character')),

  scope_id INTEGER NOT NULL DEFAULT 0
    CHECK (scope_id >= 0),

  daily_limit_usd REAL,
  monthly_limit_usd REAL,

  enabled INTEGER NOT NULL DEFAULT 1
    CHECK (enabled IN (0, 1)),

  created_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),

  updated_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),

  CHECK (
    (scope_type = 'global' AND scope_id = 0)
    OR
    (scope_type IN ('project', 'character') AND scope_id > 0)
  ),

  CHECK (daily_limit_usd IS NULL OR daily_limit_usd >= 0),
  CHECK (monthly_limit_usd IS NULL OR monthly_limit_usd >= 0),

  CHECK (
    daily_limit_usd IS NOT NULL
    OR monthly_limit_usd IS NOT NULL
  ),

  UNIQUE (scope_type, scope_id)
);

CREATE TABLE IF NOT EXISTS ai_budget_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  budget_id INTEGER NOT NULL,

  request_key TEXT NOT NULL UNIQUE,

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
    REFERENCES ai_budgets(id)
);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_budget_created
ON ai_budget_reservations(budget_id, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_status
ON ai_budget_reservations(status);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_project
ON ai_budget_reservations(project_id);

CREATE INDEX IF NOT EXISTS idx_ai_budget_reservations_character
ON ai_budget_reservations(character_id);

CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  task_id INTEGER,
  project_id INTEGER,
  character_id INTEGER,

  provider TEXT NOT NULL,
  model TEXT NOT NULL,

  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  neurons REAL NOT NULL DEFAULT 0,

  estimated_cost_usd REAL,

  status TEXT NOT NULL DEFAULT 'completed',

  usage_json TEXT,

  created_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_created
ON ai_usage(created_at);

CREATE INDEX IF NOT EXISTS idx_ai_usage_provider_model
ON ai_usage(provider, model);

CREATE INDEX IF NOT EXISTS idx_ai_usage_project
ON ai_usage(project_id);

CREATE INDEX IF NOT EXISTS idx_ai_usage_character
ON ai_usage(character_id);
