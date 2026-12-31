-- Enforce current mission and identity authorization at the route journal
-- persistence boundary. This schema change does not apply itself or dispatch work.
--
-- The application still must authenticate the source principal cryptographically.
-- This trigger independently rechecks mutable authorization state in SQLite at
-- the exact INSERT boundary, closing the read-then-write authorization race.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_current_authorization
BEFORE INSERT ON agent_mission_route_journal
WHEN NOT EXISTS (
  SELECT 1
  FROM agent_mission_envelopes AS mission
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
      SELECT 1 FROM agent_mission_envelope_events AS source_authorization
      WHERE source_authorization.mission_id = mission.mission_id
        AND source_authorization.agent_id = NEW.source_agent_id
        AND source_authorization.event_type = 'agent_authorized'
        AND source_authorization.event_sequence = (
          SELECT MAX(latest_source_authorization.event_sequence)
          FROM agent_mission_envelope_events AS latest_source_authorization
          WHERE latest_source_authorization.mission_id = mission.mission_id
            AND latest_source_authorization.agent_id = NEW.source_agent_id
            AND latest_source_authorization.event_type IN ('agent_authorized', 'agent_unauthorized')
        )
    )
    AND EXISTS (
      SELECT 1 FROM agent_mission_envelope_events AS target_authorization
      WHERE target_authorization.mission_id = mission.mission_id
        AND target_authorization.agent_id = NEW.target_agent_id
        AND target_authorization.event_type = 'agent_authorized'
        AND target_authorization.event_sequence = (
          SELECT MAX(latest_target_authorization.event_sequence)
          FROM agent_mission_envelope_events AS latest_target_authorization
          WHERE latest_target_authorization.mission_id = mission.mission_id
            AND latest_target_authorization.agent_id = NEW.target_agent_id
            AND latest_target_authorization.event_type IN ('agent_authorized', 'agent_unauthorized')
        )
    )
    AND EXISTS (
      SELECT 1 FROM agent_mission_envelope_events AS route_scope
      WHERE route_scope.mission_id = mission.mission_id
        AND route_scope.scope = 'mission:route'
        AND route_scope.event_type = 'scope_granted'
        AND route_scope.event_sequence = (
          SELECT MAX(latest_route_scope.event_sequence)
          FROM agent_mission_envelope_events AS latest_route_scope
          WHERE latest_route_scope.mission_id = mission.mission_id
            AND latest_route_scope.scope = 'mission:route'
            AND latest_route_scope.event_type IN ('scope_granted', 'scope_revoked')
        )
    )
    AND EXISTS (
      SELECT 1
      FROM agent_identity_registry AS source_identity
      WHERE source_identity.agent_id = NEW.source_agent_id
        AND NEW.source_role_id = COALESCE((
          SELECT source_role.role_id
          FROM agent_identity_events AS source_role
          WHERE source_role.agent_id = source_identity.agent_id
            AND source_role.event_type = 'role_bound'
          ORDER BY source_role.event_sequence DESC LIMIT 1
        ), source_identity.initial_role_id)
        AND NEW.source_role_binding_version = COALESCE((
          SELECT source_role_version.role_binding_version
          FROM agent_identity_events AS source_role_version
          WHERE source_role_version.agent_id = source_identity.agent_id
            AND source_role_version.event_type = 'role_bound'
          ORDER BY source_role_version.event_sequence DESC LIMIT 1
        ), 1)
        AND COALESCE((
          SELECT source_status.status
          FROM agent_identity_events AS source_status
          WHERE source_status.agent_id = source_identity.agent_id
            AND source_status.event_type = 'status_changed'
          ORDER BY source_status.event_sequence DESC LIMIT 1
        ), 'active') = 'active'
        AND EXISTS (
          SELECT 1 FROM agent_identity_credentials AS source_credential
          WHERE source_credential.agent_id = source_identity.agent_id
            AND NOT EXISTS (
              SELECT 1 FROM agent_identity_events AS source_credential_revocation
              WHERE source_credential_revocation.agent_id = source_identity.agent_id
                AND source_credential_revocation.event_type = 'credential_key_revoked'
                AND source_credential_revocation.credential_key_id = source_credential.credential_key_id
            )
        )
        AND EXISTS (
          SELECT 1 FROM agent_identity_events AS source_scope
          WHERE source_scope.agent_id = source_identity.agent_id
            AND source_scope.scope = 'mission:route'
            AND source_scope.event_type = 'scope_granted'
            AND source_scope.event_sequence = (
              SELECT MAX(latest_source_scope.event_sequence)
              FROM agent_identity_events AS latest_source_scope
              WHERE latest_source_scope.agent_id = source_identity.agent_id
                AND latest_source_scope.scope = 'mission:route'
                AND latest_source_scope.event_type IN ('scope_granted', 'scope_revoked')
            )
        )
    )
    AND EXISTS (
      SELECT 1
      FROM agent_identity_registry AS target_identity
      WHERE target_identity.agent_id = NEW.target_agent_id
        AND NEW.target_role_id = COALESCE((
          SELECT target_role.role_id
          FROM agent_identity_events AS target_role
          WHERE target_role.agent_id = target_identity.agent_id
            AND target_role.event_type = 'role_bound'
          ORDER BY target_role.event_sequence DESC LIMIT 1
        ), target_identity.initial_role_id)
        AND NEW.target_role_binding_version = COALESCE((
          SELECT target_role_version.role_binding_version
          FROM agent_identity_events AS target_role_version
          WHERE target_role_version.agent_id = target_identity.agent_id
            AND target_role_version.event_type = 'role_bound'
          ORDER BY target_role_version.event_sequence DESC LIMIT 1
        ), 1)
        AND COALESCE((
          SELECT target_status.status
          FROM agent_identity_events AS target_status
          WHERE target_status.agent_id = target_identity.agent_id
            AND target_status.event_type = 'status_changed'
          ORDER BY target_status.event_sequence DESC LIMIT 1
        ), 'active') = 'active'
        AND EXISTS (
          SELECT 1 FROM agent_identity_credentials AS target_credential
          WHERE target_credential.agent_id = target_identity.agent_id
            AND NOT EXISTS (
              SELECT 1 FROM agent_identity_events AS target_credential_revocation
              WHERE target_credential_revocation.agent_id = target_identity.agent_id
                AND target_credential_revocation.event_type = 'credential_key_revoked'
                AND target_credential_revocation.credential_key_id = target_credential.credential_key_id
            )
        )
        AND EXISTS (
          SELECT 1 FROM agent_identity_events AS target_scope
          WHERE target_scope.agent_id = target_identity.agent_id
            AND target_scope.scope = 'mission:route'
            AND target_scope.event_type = 'scope_granted'
            AND target_scope.event_sequence = (
              SELECT MAX(latest_target_scope.event_sequence)
              FROM agent_identity_events AS latest_target_scope
              WHERE latest_target_scope.agent_id = target_identity.agent_id
                AND latest_target_scope.scope = 'mission:route'
                AND latest_target_scope.event_type IN ('scope_granted', 'scope_revoked')
            )
        )
    )
)
BEGIN
  SELECT RAISE(ABORT, 'mission route current authorization is not valid');
END;
