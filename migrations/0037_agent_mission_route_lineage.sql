-- Enforce predecessor and finding lineage for the VCS mission route chain.
-- This is a schema-only guard: it records no tasks and dispatches no work.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_lineage
BEFORE INSERT ON agent_mission_route_journal
WHEN NOT (
  NEW.route_type = 'qa_finding_to_senior'
  OR
  (
    NEW.route_type = 'senior_to_specialist_fixer'
    AND EXISTS (
      SELECT 1
      FROM agent_mission_route_journal AS finding_route
      WHERE finding_route.mission_id = NEW.mission_id
        AND finding_route.root_mission_id = NEW.root_mission_id
        AND finding_route.route_type = 'qa_finding_to_senior'
        AND finding_route.finding_id = NEW.finding_id
        AND finding_route.task_id = NEW.parent_task_id
        AND finding_route.target_agent_id = NEW.source_agent_id
        AND finding_route.route_sequence < NEW.route_sequence
    )
  )
  OR
  (
    NEW.route_type = 'specialist_fixer_result_to_senior'
    AND EXISTS (
      SELECT 1
      FROM agent_mission_route_journal AS fixer_dispatch
      WHERE fixer_dispatch.mission_id = NEW.mission_id
        AND fixer_dispatch.root_mission_id = NEW.root_mission_id
        AND fixer_dispatch.route_type = 'senior_to_specialist_fixer'
        AND fixer_dispatch.task_id = NEW.task_id
        AND fixer_dispatch.parent_task_id = NEW.parent_task_id
        AND fixer_dispatch.source_agent_id = NEW.target_agent_id
        AND fixer_dispatch.source_role_id = NEW.target_role_id
        AND fixer_dispatch.target_agent_id = NEW.source_agent_id
        AND fixer_dispatch.target_role_id = NEW.source_role_id
        AND fixer_dispatch.route_sequence < NEW.route_sequence
    )
  )
  OR
  (
    NEW.route_type = 'senior_to_qa_reverification'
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
        AND NEW.reviewed_agent_id != finding_route.source_agent_id
    )
  )
  OR
  (
    NEW.route_type = 'senior_final_result_to_central'
    AND EXISTS (
      SELECT 1
      FROM agent_mission_route_journal AS qa_reverification
      WHERE qa_reverification.mission_id = NEW.mission_id
        AND qa_reverification.root_mission_id = NEW.root_mission_id
        AND qa_reverification.route_type = 'senior_to_qa_reverification'
        AND qa_reverification.task_id = NEW.task_id
        AND qa_reverification.parent_task_id = NEW.parent_task_id
        AND qa_reverification.source_agent_id = NEW.source_agent_id
        AND qa_reverification.route_sequence < NEW.route_sequence
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'mission route predecessor or finding lineage is invalid');
END;
