-- Isolated Stage A1 rehearsal fixture derived from the reviewed Production agent_tasks baseline.
-- This file is ONLY for vcs-durable-task-stage-a1-nonprod. It contains synthetic rows.
-- The four legacy statuses are intentionally represented; no Production data is copied.

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'active',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  name TEXT NOT NULL,
  character_type TEXT,
  description TEXT,
  status TEXT DEFAULT 'draft',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE content (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  title TEXT,
  script TEXT,
  media_url TEXT,
  platform TEXT,
  status TEXT DEFAULT 'draft',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (character_id) REFERENCES characters(id)
);

CREATE TABLE agent_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  character_id INTEGER,
  content_id INTEGER,
  agent_role TEXT NOT NULL,
  task_type TEXT NOT NULL,
  input_data TEXT,
  output_data TEXT,
  status TEXT DEFAULT 'queued',
  priority INTEGER DEFAULT 5,
  attempts INTEGER DEFAULT 0,
  error_message TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME,
  completed_at DATETIME,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (character_id) REFERENCES characters(id),
  FOREIGN KEY (content_id) REFERENCES content(id)
);

INSERT INTO projects (id, name, description) VALUES (1, 'Stage A1 synthetic fixture', 'Non-production migration rehearsal only');
INSERT INTO characters (id, project_id, name) VALUES (1, 1, 'Synthetic fixture character');
INSERT INTO content (id, character_id, content_type, title) VALUES (1, 1, 'script', 'Synthetic fixture content');

INSERT INTO agent_tasks
  (id, project_id, character_id, content_id, agent_role, task_type, input_data, output_data, status, priority, attempts, error_message, created_at, started_at, completed_at)
VALUES
  (101, 1, 1, 1, 'scriptwriter', 'fixture_queued', '{"case":"queued"}', NULL, 'queued', 5, 0, NULL, '2026-12-01 00:00:00', NULL, NULL),
  (102, 1, 1, 1, 'scriptwriter', 'fixture_processing', '{"case":"processing"}', NULL, 'processing', 5, 1, NULL, '2026-12-01 00:01:00', '2026-12-01 00:02:00', NULL),
  (103, 1, 1, 1, 'scriptwriter', 'fixture_completed', '{"case":"completed"}', '{"ok":true}', 'completed', 5, 1, NULL, '2026-12-01 00:03:00', '2026-12-01 00:04:00', '2026-12-01 00:05:00'),
  (104, 1, 1, 1, 'scriptwriter', 'fixture_failed', '{"case":"failed"}', NULL, 'failed', 5, 2, 'synthetic legacy failure', '2026-12-01 00:06:00', '2026-12-01 00:07:00', '2026-12-01 00:08:00');
