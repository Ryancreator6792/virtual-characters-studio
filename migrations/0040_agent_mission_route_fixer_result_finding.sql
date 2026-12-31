-- Require a fixer result to preserve the exact finding identity of its dispatch.
-- This prevents an internally valid task hand-back from being relabeled to
-- another QA finding before independent re-verification.
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_fixer_result_finding
BEFORE INSERT ON agent_mission_route_journal
WHEN NEW.route_type = 'specialist_fixer_result_to_senior'
 AND (
   NEW.finding_id IS NULL
   OR NOT EXISTS (
     SELECT 1
     FROM agent_mission_route_journal AS fixer_dispatch
     WHERE fixer_dispatch.mission_id = NEW.mission_id
       AND fixer_dispatch.root_mission_id = NEW.root_mission_id
       AND fixer_dispatch.route_type = 'senior_to_specialist_fixer'
       AND fixer_dispatch.task_id = NEW.task_id
       AND fixer_dispatch.parent_task_id = NEW.parent_task_id
       AND fixer_dispatch.finding_id = NEW.finding_id
       AND fixer_dispatch.source_agent_id = NEW.target_agent_id
       AND fixer_dispatch.source_role_id = NEW.target_role_id
       AND fixer_dispatch.target_agent_id = NEW.source_agent_id
       AND fixer_dispatch.target_role_id = NEW.source_role_id
       AND fixer_dispatch.route_sequence < NEW.route_sequence
   )
 )
BEGIN
  SELECT RAISE(ABORT, 'fixer result must preserve exact dispatch finding lineage');
END;
