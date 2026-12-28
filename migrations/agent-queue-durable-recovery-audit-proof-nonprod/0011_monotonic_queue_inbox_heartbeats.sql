-- Persist the latest accepted heartbeat for each active Queue inbox reservation.
-- Existing active reservations start from their original receipt timestamp.
ALTER TABLE agent_task_queue_inbox ADD COLUMN heartbeat_at TEXT;

UPDATE agent_task_queue_inbox
SET heartbeat_at = received_at
WHERE state = 'processing' AND heartbeat_at IS NULL;
