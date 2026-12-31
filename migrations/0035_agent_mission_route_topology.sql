-- Enforce the VCS mission-route topology at the append-only SQL boundary.
-- This protects route type/role pairing and independent QA reviewer identity.
-- It does not authenticate the caller or dispatch/execute any work.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_topology
BEFORE INSERT ON agent_mission_route_journal
WHEN NOT (
  (
    NEW.route_type = 'qa_finding_to_senior'
    AND NEW.source_role_id = 'qa_test_agent'
    AND NEW.target_role_id = 'senior_engineering_agent'
    AND NEW.finding_id IS NOT NULL
    AND NEW.parent_task_id IS NULL
    AND NEW.reviewed_agent_id IS NULL
  )
  OR
  (
    NEW.route_type = 'senior_to_specialist_fixer'
    AND NEW.source_role_id = 'senior_engineering_agent'
    AND NEW.target_role_id IN (
      'specialist_fixer_agent',
      'repository_engineering_agent',
      'infrastructure_operations_agent',
      'security_analysis_agent',
      'debugging_agent',
      'database_integrity_agent'
    )
    AND NEW.parent_task_id IS NOT NULL
    AND NEW.finding_id IS NOT NULL
    AND NEW.reviewed_agent_id IS NULL
  )
  OR
  (
    NEW.route_type = 'specialist_fixer_result_to_senior'
    AND NEW.source_role_id IN (
      'specialist_fixer_agent',
      'repository_engineering_agent',
      'infrastructure_operations_agent',
      'security_analysis_agent',
      'debugging_agent',
      'database_integrity_agent'
    )
    AND NEW.target_role_id = 'senior_engineering_agent'
    AND NEW.parent_task_id IS NOT NULL
    AND NEW.reviewed_agent_id IS NULL
  )
  OR
  (
    NEW.route_type = 'senior_to_qa_reverification'
    AND NEW.source_role_id = 'senior_engineering_agent'
    AND NEW.target_role_id = 'qa_test_agent'
    AND NEW.parent_task_id IS NOT NULL
    AND NEW.reviewed_agent_id IS NOT NULL
    AND NEW.reviewed_agent_id NOT IN (NEW.source_agent_id, NEW.target_agent_id)
    AND EXISTS (
      SELECT 1
      FROM agent_identity_registry AS reviewer
      WHERE reviewer.agent_id = NEW.reviewed_agent_id
        AND COALESCE((
          SELECT reviewer_role.role_id
          FROM agent_identity_events AS reviewer_role
          WHERE reviewer_role.agent_id = reviewer.agent_id
            AND reviewer_role.event_type = 'role_bound'
          ORDER BY reviewer_role.event_sequence DESC LIMIT 1
        ), reviewer.initial_role_id) = 'qa_test_agent'
        AND COALESCE((
          SELECT reviewer_status.status
          FROM agent_identity_events AS reviewer_status
          WHERE reviewer_status.agent_id = reviewer.agent_id
            AND reviewer_status.event_type = 'status_changed'
          ORDER BY reviewer_status.event_sequence DESC LIMIT 1
        ), 'active') = 'active'
        AND EXISTS (
          SELECT 1 FROM agent_identity_credentials AS reviewer_credential
          WHERE reviewer_credential.agent_id = reviewer.agent_id
            AND NOT EXISTS (
              SELECT 1 FROM agent_identity_events AS reviewer_revocation
              WHERE reviewer_revocation.agent_id = reviewer.agent_id
                AND reviewer_revocation.event_type = 'credential_key_revoked'
                AND reviewer_revocation.credential_key_id = reviewer_credential.credential_key_id
            )
        )
        AND EXISTS (
          SELECT 1 FROM agent_identity_events AS reviewer_scope
          WHERE reviewer_scope.agent_id = reviewer.agent_id
            AND reviewer_scope.scope = 'mission:route'
            AND reviewer_scope.event_type = 'scope_granted'
            AND reviewer_scope.event_sequence = (
              SELECT MAX(latest_reviewer_scope.event_sequence)
              FROM agent_identity_events AS latest_reviewer_scope
              WHERE latest_reviewer_scope.agent_id = reviewer.agent_id
                AND latest_reviewer_scope.scope = 'mission:route'
                AND latest_reviewer_scope.event_type IN ('scope_granted', 'scope_revoked')
            )
        )
        AND EXISTS (
          SELECT 1 FROM agent_mission_envelope_events AS reviewer_mission
          WHERE reviewer_mission.mission_id = NEW.mission_id
            AND reviewer_mission.agent_id = reviewer.agent_id
            AND reviewer_mission.event_type = 'agent_authorized'
            AND reviewer_mission.event_sequence = (
              SELECT MAX(latest_reviewer_mission.event_sequence)
              FROM agent_mission_envelope_events AS latest_reviewer_mission
              WHERE latest_reviewer_mission.mission_id = NEW.mission_id
                AND latest_reviewer_mission.agent_id = reviewer.agent_id
                AND latest_reviewer_mission.event_type IN ('agent_authorized', 'agent_unauthorized')
            )
        )
    )
  )
  OR
  (
    NEW.route_type = 'senior_final_result_to_central'
    AND NEW.source_role_id = 'senior_engineering_agent'
    AND NEW.target_role_id = 'central_intelligence'
    AND NEW.parent_task_id IS NOT NULL
    AND NEW.reviewed_agent_id IS NULL
  )
)
BEGIN
  SELECT RAISE(ABORT, 'mission route topology or independent reviewer is invalid');
END;
