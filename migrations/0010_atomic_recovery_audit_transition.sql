-- Stage B4: transaction marker for atomic task-state + recovery-audit commits.
-- Additive only. This migration is not applied to remote or Production D1 by this change.

ALTER TABLE agent_tasks ADD COLUMN recovery_transition_id TEXT
  CHECK (
    recovery_transition_id IS NULL
    OR (
      length(recovery_transition_id) = 32
      AND recovery_transition_id NOT GLOB '*[^0-9a-f]*'
    )
  );

CREATE UNIQUE INDEX idx_agent_tasks_recovery_transition_id
ON agent_tasks(recovery_transition_id)
WHERE recovery_transition_id IS NOT NULL;
