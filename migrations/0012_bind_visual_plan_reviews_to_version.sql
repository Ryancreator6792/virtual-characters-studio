ALTER TABLE visual_execution_plan_reviews
ADD COLUMN plan_fingerprint TEXT
  CHECK (
    plan_fingerprint IS NULL OR
    (length(plan_fingerprint) = 64 AND plan_fingerprint NOT GLOB '*[^0-9a-f]*')
  );

CREATE INDEX IF NOT EXISTS idx_visual_execution_plan_reviews_version
ON visual_execution_plan_reviews (execution_plan_task_id, plan_fingerprint, id DESC);
