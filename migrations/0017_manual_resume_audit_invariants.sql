-- Stage B10: enforce lifecycle/audit consistency for manual-resume authorizations.
-- Repository-only migration; do not apply to a remote D1 database in this change.
-- Lifecycle timestamps must fall strictly inside the authorization validity window.
DROP TRIGGER owner_manual_resume_authorizations_status_transition_guard;

CREATE TRIGGER owner_manual_resume_authorizations_status_transition_guard
BEFORE UPDATE ON owner_manual_resume_authorizations
WHEN NOT (
 OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
 AND NEW.consumed_at IS OLD.consumed_at
 AND NEW.consumed_by IS OLD.consumed_by
 AND NEW.authorization_id IS OLD.authorization_id
 AND NEW.owner_id IS OLD.owner_id
 AND NEW.task_id IS OLD.task_id
 AND NEW.scope IS OLD.scope
 AND NEW.inspection_digest IS OLD.inspection_digest
 AND NEW.issued_at IS OLD.issued_at
 AND NEW.expires_at IS OLD.expires_at
 AND julianday(NEW.revoked_at) > julianday(OLD.issued_at)
 AND julianday(NEW.revoked_at) < julianday(OLD.expires_at)
) AND NOT (
 OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL
 AND NEW.consumed_by='owner'
 AND NEW.revoked_at IS OLD.revoked_at
 AND NEW.authorization_id IS OLD.authorization_id
 AND NEW.owner_id IS OLD.owner_id
 AND NEW.task_id IS OLD.task_id
 AND NEW.scope IS OLD.scope
 AND NEW.inspection_digest IS OLD.inspection_digest
 AND NEW.issued_at IS OLD.issued_at
 AND NEW.expires_at IS OLD.expires_at
 AND julianday(NEW.consumed_at) > julianday(OLD.issued_at)
 AND julianday(NEW.consumed_at) < julianday(OLD.expires_at)
)
BEGIN
 SELECT RAISE(ABORT,'Invalid or out-of-window manual resume authorization transition');
END;

-- One immutable lifecycle receipt of each type per authorization.
CREATE UNIQUE INDEX idx_owner_manual_resume_audit_one_event_per_type
ON owner_manual_resume_authorization_audit(authorization_id,event_type);

-- A receipt must exactly describe the matching persisted authorization state.
CREATE TRIGGER owner_manual_resume_authorization_audit_validate_insert
BEFORE INSERT ON owner_manual_resume_authorization_audit
WHEN NOT EXISTS (
 SELECT 1
 FROM owner_manual_resume_authorizations a
 WHERE a.authorization_id=NEW.authorization_id
   AND a.owner_id=NEW.owner_id
   AND a.task_id=NEW.task_id
   AND a.inspection_digest=NEW.inspection_digest
   AND (
     (NEW.event_type='issued'
       AND NEW.event_at=a.issued_at
       AND a.revoked_at IS NULL
       AND a.consumed_at IS NULL)
     OR
     (NEW.event_type='revoked'
       AND NEW.event_at=a.revoked_at
       AND a.revoked_at IS NOT NULL
       AND a.consumed_at IS NULL)
     OR
     (NEW.event_type='consumed'
       AND NEW.event_at=a.consumed_at
       AND a.consumed_at IS NOT NULL
       AND a.revoked_at IS NULL)
   )
)
BEGIN
 SELECT RAISE(ABORT,'Manual resume audit receipt does not match authorization lifecycle state');
END;
