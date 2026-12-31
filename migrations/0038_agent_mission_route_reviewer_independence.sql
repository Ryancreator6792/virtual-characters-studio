-- Require the independent QA reviewer to differ from every participant
-- in the original finding and corrective-fix chain.
CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_reviewer_independence
BEFORE INSERT ON agent_mission_route_journal
WHEN NEW.route_type = 'senior_to_qa_reverification'
 AND EXISTS (
   SELECT 1
   FROM agent_mission_route_journal AS fixer_result
   JOIN agent_mission_route_journal AS fixer_dispatch
     ON fixer_dispatch.mission_id = fixer_result.mission_id
    AND fixer_dispatch.root_mission_id = fixer_result.root_mission_id
    AND fixer_dispatch.route_type = 'senior_to_specialist_fixer'
    AND fixer_dispatch.task_id = fixer_result.task_id
    AND fixer_dispatch.parent_task_id = fixer_result.parent_task_id
    AND fixer_dispatch.target_agent_id = fixer_result.source_agent_id
    AND fixer_dispatch.target_role_id = fixer_result.source_role_id
    AND fixer_dispatch.source_agent_id = fixer_result.target_agent_id
   JOIN agent_mission_route_journal AS finding_route
     ON finding_route.mission_id = fixer_dispatch.mission_id
    AND finding_route.root_mission_id = fixer_dispatch.root_mission_id
    AND finding_route.route_type = 'qa_finding_to_senior'
    AND finding_route.finding_id = fixer_dispatch.finding_id
    AND finding_route.task_id = fixer_dispatch.parent_task_id
    AND finding_route.target_agent_id = fixer_dispatch.source_agent_id
   WHERE fixer_result.mission_id = NEW.mission_id
     AND fixer_result.root_mission_id = NEW.root_mission_id
     AND fixer_result.route_type = 'specialist_fixer_result_to_senior'
     AND fixer_result.task_id = NEW.task_id
     AND fixer_result.parent_task_id = NEW.parent_task_id
     AND fixer_result.target_agent_id = NEW.source_agent_id
     AND fixer_result.route_sequence < NEW.route_sequence
     AND fixer_dispatch.route_sequence < fixer_result.route_sequence
     AND finding_route.route_sequence < fixer_dispatch.route_sequence
     AND NEW.reviewed_agent_id IN (
       finding_route.source_agent_id,
       fixer_dispatch.source_agent_id,
       fixer_dispatch.target_agent_id
     )
 )
BEGIN
  SELECT RAISE(ABORT, 'QA re-verification reviewer must be independent of the finding and fixer chain');
END;
