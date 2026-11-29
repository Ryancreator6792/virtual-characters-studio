CREATE TABLE IF NOT EXISTS image_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id INTEGER NOT NULL,
  provider_id TEXT NOT NULL,
  model_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'succeeded', 'failed', 'cancelled')),
  prompt TEXT NOT NULL,
  result_storage_key TEXT,
  result_content_type TEXT,
  error_code TEXT,
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0
    CHECK (attempt_count >= 0),
  idempotency_key TEXT UNIQUE,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  started_at TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_image_jobs_status_created
ON image_jobs(status, created_at);

CREATE INDEX IF NOT EXISTS idx_image_jobs_character_created
ON image_jobs(character_id, created_at);

CREATE INDEX IF NOT EXISTS idx_image_jobs_provider_status
ON image_jobs(provider_id, status);