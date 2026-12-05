
CREATE TABLE IF NOT EXISTS visual_execution_plan_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  execution_plan_task_id INTEGER NOT NULL,

  decision TEXT NOT NULL
    CHECK (decision IN ('approved', 'rejected')),

  reviewed_by TEXT NOT NULL DEFAULT 'owner'
    CHECK (reviewed_by = 'owner'),

  review_note TEXT
    CHECK (
      review_note IS NULL OR
      length(review_note) <= 2000
    ),

  created_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS
idx_visual_execution_plan_reviews_task
ON visual_execution_plan_reviews (
  execution_plan_task_id,
  id DESC
);

CREATE INDEX IF NOT EXISTS
idx_visual_execution_plan_reviews_decision
ON visual_execution_plan_reviews (
  decision,
  created_at
);
