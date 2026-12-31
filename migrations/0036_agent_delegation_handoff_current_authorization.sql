-- Revalidate delegation authority at the durable handoff INSERT boundary.
-- The source assertion remains an application-layer cryptographic requirement.
-- This trigger independently checks current mission, identity, scope, role,
-- and credential state at the exact persistence point.

ALTER TABLE agent_delegation_handoff_journal
  ADD COLUMN target_role_binding_version INTEGER NOT NULL DEFAULT 1
  CHECK (target_role_binding_version > 0);

CREATE TRIGGER IF NOT EXISTS trg_agent_delegation_handoff_current_authorization
BEFORE INSERT ON agent_delegation_handoff_journal
WHEN NOT (
  NEW.delegator_scope = 'mission:delegate'
  AND NEW.target_scope = 'mission:accept_delegation'
  AND NEW.delegator_agent_id != NEW.target_agent_id
  AND EXISTS (
    SELECT 1 FROM agent_mission_envelopes AS mission
    WHERE mission.mission_id = NEW.mission_id
      AND mission.root_mission_id = NEW.root_mission_id
      AND mission.expires_at > ((julianday('now') - 2440587.5) * 86400000.0)
      AND EXISTS (
        SELECT 1 FROM agent_mission_envelope_events AS activation
        WHERE activation.mission_id = mission.mission_id
          AND activation.event_sequence = 1
          AND activation.event_type = 'mission_activated'
      )
      AND NOT EXISTS (
        SELECT 1 FROM agent_mission_envelope_events AS terminal
        WHERE terminal.mission_id = mission.mission_id
          AND terminal.event_type IN ('mission_completed', 'mission_revoked')
      )
      AND EXISTS (
        SELECT 1 FROM agent_mission_envelope_events AS source_auth
        WHERE source_auth.mission_id = mission.mission_id
          AND source_auth.agent_id = NEW.delegator_agent_id
          AND source_auth.event_type = 'agent_authorized'
          AND source_auth.event_sequence = (
            SELECT MAX(latest.event_sequence)
            FROM agent_mission_envelope_events AS latest
            WHERE latest.mission_id = mission.mission_id
              AND latest.agent_id = NEW.delegator_agent_id
              AND latest.event_type IN ('agent_authorized', 'agent_unauthorized')
          )
      )
      AND EXISTS (
        SELECT 1 FROM agent_mission_envelope_events AS target_auth
        WHERE target_auth.mission_id = mission.mission_id
          AND target_auth.agent_id = NEW.target_agent_id
          AND target_auth.event_type = 'agent_authorized'
          AND target_auth.event_sequence = (
            SELECT MAX(latest.event_sequence)
            FROM agent_mission_envelope_events AS latest
            WHERE latest.mission_id = mission.mission_id
              AND latest.agent_id = NEW.target_agent_id
              AND latest.event_type IN ('agent_authorized', 'agent_unauthorized')
          )
      )
      AND EXISTS (
        SELECT 1 FROM agent_mission_envelope_events AS source_scope
        WHERE source_scope.mission_id = mission.mission_id
          AND source_scope.scope = NEW.delegator_scope
          AND source_scope.event_type = 'scope_granted'
          AND source_scope.event_sequence = (
            SELECT MAX(latest.event_sequence)
            FROM agent_mission_envelope_events AS latest
            WHERE latest.mission_id = mission.mission_id
              AND latest.scope = NEW.delegator_scope
              AND latest.event_type IN ('scope_granted', 'scope_revoked')
          )
      )
      AND EXISTS (
        SELECT 1 FROM agent_mission_envelope_events AS target_scope
        WHERE target_scope.mission_id = mission.mission_id
          AND target_scope.scope = NEW.target_scope
          AND target_scope.event_type = 'scope_granted'
          AND target_scope.event_sequence = (
            SELECT MAX(latest.event_sequence)
            FROM agent_mission_envelope_events AS latest
            WHERE latest.mission_id = mission.mission_id
              AND latest.scope = NEW.target_scope
              AND latest.event_type IN ('scope_granted', 'scope_revoked')
          )
      )
  )
  AND EXISTS (
    SELECT 1 FROM agent_identity_registry AS source
    WHERE source.agent_id = NEW.delegator_agent_id
      AND NEW.delegator_role_id = COALESCE((
        SELECT role_event.role_id FROM agent_identity_events AS role_event
        WHERE role_event.agent_id = source.agent_id AND role_event.event_type = 'role_bound'
        ORDER BY role_event.event_sequence DESC LIMIT 1
      ), source.initial_role_id)
      AND NEW.delegator_role_binding_version = COALESCE((
        SELECT version_event.role_binding_version FROM agent_identity_events AS version_event
        WHERE version_event.agent_id = source.agent_id AND version_event.event_type = 'role_bound'
        ORDER BY version_event.event_sequence DESC LIMIT 1
      ), 1)
      AND COALESCE((
        SELECT status_event.status FROM agent_identity_events AS status_event
        WHERE status_event.agent_id = source.agent_id AND status_event.event_type = 'status_changed'
        ORDER BY status_event.event_sequence DESC LIMIT 1
      ), 'active') = 'active'
      AND EXISTS (
        SELECT 1 FROM agent_identity_credentials AS credential
        WHERE credential.agent_id = source.agent_id
          AND NOT EXISTS (
            SELECT 1 FROM agent_identity_events AS revoked
            WHERE revoked.agent_id = source.agent_id
              AND revoked.event_type = 'credential_key_revoked'
              AND revoked.credential_key_id = credential.credential_key_id
          )
      )
      AND EXISTS (
        SELECT 1 FROM agent_identity_events AS scope_event
        WHERE scope_event.agent_id = source.agent_id
          AND scope_event.scope = NEW.delegator_scope
          AND scope_event.event_type = 'scope_granted'
          AND scope_event.event_sequence = (
            SELECT MAX(latest.event_sequence)
            FROM agent_identity_events AS latest
            WHERE latest.agent_id = source.agent_id
              AND latest.scope = NEW.delegator_scope
              AND latest.event_type IN ('scope_granted', 'scope_revoked')
          )
      )
  )
  AND EXISTS (
    SELECT 1 FROM agent_identity_registry AS target
    WHERE target.agent_id = NEW.target_agent_id
      AND NEW.target_role_id = COALESCE((
        SELECT role_event.role_id FROM agent_identity_events AS role_event
        WHERE role_event.agent_id = target.agent_id AND role_event.event_type = 'role_bound'
        ORDER BY role_event.event_sequence DESC LIMIT 1
      ), target.initial_role_id)
      AND NEW.target_role_binding_version = COALESCE((
        SELECT version_event.role_binding_version FROM agent_identity_events AS version_event
        WHERE version_event.agent_id = target.agent_id AND version_event.event_type = 'role_bound'
        ORDER BY version_event.event_sequence DESC LIMIT 1
      ), 1)
      AND COALESCE((
        SELECT status_event.status FROM agent_identity_events AS status_event
        WHERE status_event.agent_id = target.agent_id AND status_event.event_type = 'status_changed'
        ORDER BY status_event.event_sequence DESC LIMIT 1
      ), 'active') = 'active'
      AND EXISTS (
        SELECT 1 FROM agent_identity_credentials AS credential
        WHERE credential.agent_id = target.agent_id
          AND NOT EXISTS (
            SELECT 1 FROM agent_identity_events AS revoked
            WHERE revoked.agent_id = target.agent_id
              AND revoked.event_type = 'credential_key_revoked'
              AND revoked.credential_key_id = credential.credential_key_id
          )
      )
      AND EXISTS (
        SELECT 1 FROM agent_identity_events AS scope_event
        WHERE scope_event.agent_id = target.agent_id
          AND scope_event.scope = NEW.target_scope
          AND scope_event.event_type = 'scope_granted'
          AND scope_event.event_sequence = (
            SELECT MAX(latest.event_sequence)
            FROM agent_identity_events AS latest
            WHERE latest.agent_id = target.agent_id
              AND latest.scope = NEW.target_scope
              AND latest.event_type IN ('scope_granted', 'scope_revoked')
          )
      )
  )
  AND (
    (NEW.delegator_role_id = 'central_intelligence' AND NEW.target_role_id IN (
      'senior_engineering_agent', 'security_lead',
      'qa_independent_verification_lead', 'infrastructure_reliability_lead',
      'data_database_lead', 'product_experience_lead',
      'research_provider_evaluation_lead', 'finance_business_operations_lead',
      'trust_safety_rights_marketplace_lead'
    ))
    OR
    (NEW.delegator_role_id = 'senior_engineering_agent' AND NEW.target_role_id IN (
      'repository_engineering_agent', 'infrastructure_operations_agent',
      'security_analysis_agent', 'debugging_agent', 'database_integrity_agent',
      'release_readiness_agent', 'product_research_agent', 'specialist_fixer_agent'
    ))
    OR (NEW.delegator_role_id = 'security_lead' AND NEW.target_role_id = 'security_analysis_agent')
    OR (NEW.delegator_role_id = 'qa_independent_verification_lead' AND NEW.target_role_id = 'qa_test_agent')
    OR (NEW.delegator_role_id = 'infrastructure_reliability_lead' AND NEW.target_role_id = 'infrastructure_operations_agent')
    OR (NEW.delegator_role_id = 'data_database_lead' AND NEW.target_role_id = 'database_integrity_agent')
    OR (NEW.delegator_role_id IN ('product_experience_lead', 'research_provider_evaluation_lead')
        AND NEW.target_role_id = 'product_research_agent')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'delegation handoff current authorization is not valid');
END;
