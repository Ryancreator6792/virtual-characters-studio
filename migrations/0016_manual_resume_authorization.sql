-- Stage B9: durable, single-use manual resume authorization records.
-- Repository-only migration; no remote D1 application is performed.
-- Consuming a record never resumes a task or invokes an executor.
CREATE TABLE owner_manual_resume_authorizations (
 authorization_id TEXT PRIMARY KEY NOT NULL CHECK(length(authorization_id) BETWEEN 16 AND 128),
 owner_id TEXT NOT NULL CHECK(owner_id='owner'),
 task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
 scope TEXT NOT NULL CHECK(scope='manual_resume'),
 inspection_digest TEXT NOT NULL CHECK(length(inspection_digest)=64 AND inspection_digest NOT GLOB '*[^0-9a-f]*'),
 issued_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, consumed_at TEXT,
 consumed_by TEXT CHECK(consumed_by IS NULL OR consumed_by='owner'),
 CHECK(expires_at>issued_at),
 CHECK((consumed_at IS NULL AND consumed_by IS NULL) OR (consumed_at IS NOT NULL AND consumed_by='owner')),
 CHECK(revoked_at IS NULL OR consumed_at IS NULL)
);
CREATE INDEX idx_owner_manual_resume_authorizations_task ON owner_manual_resume_authorizations(task_id,issued_at DESC);
CREATE TABLE owner_manual_resume_authorization_audit (
 event_id TEXT PRIMARY KEY NOT NULL CHECK(length(event_id) BETWEEN 16 AND 128),
 authorization_id TEXT NOT NULL REFERENCES owner_manual_resume_authorizations(authorization_id) ON DELETE RESTRICT,
 owner_id TEXT NOT NULL CHECK(owner_id='owner'),
 task_id INTEGER NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
 inspection_digest TEXT NOT NULL CHECK(length(inspection_digest)=64 AND inspection_digest NOT GLOB '*[^0-9a-f]*'),
 event_type TEXT NOT NULL CHECK(event_type IN ('issued','revoked','consumed')), event_at TEXT NOT NULL
);
CREATE INDEX idx_owner_manual_resume_authorization_audit_auth ON owner_manual_resume_authorization_audit(authorization_id,event_at);
CREATE TRIGGER owner_manual_resume_authorizations_identity_immutable
BEFORE UPDATE OF authorization_id,owner_id,task_id,scope,inspection_digest,issued_at,expires_at
ON owner_manual_resume_authorizations BEGIN SELECT RAISE(ABORT,'Manual resume authorization identity is immutable'); END;
CREATE TRIGGER owner_manual_resume_authorizations_status_transition_guard
BEFORE UPDATE ON owner_manual_resume_authorizations
WHEN NOT (
 OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.consumed_at IS OLD.consumed_at
 AND NEW.consumed_by IS OLD.consumed_by AND NEW.authorization_id IS OLD.authorization_id
 AND NEW.owner_id IS OLD.owner_id AND NEW.task_id IS OLD.task_id AND NEW.scope IS OLD.scope
 AND NEW.inspection_digest IS OLD.inspection_digest AND NEW.issued_at IS OLD.issued_at AND NEW.expires_at IS OLD.expires_at
) AND NOT (
 OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL AND NEW.consumed_by='owner'
 AND NEW.revoked_at IS OLD.revoked_at AND NEW.authorization_id IS OLD.authorization_id
 AND NEW.owner_id IS OLD.owner_id AND NEW.task_id IS OLD.task_id AND NEW.scope IS OLD.scope
 AND NEW.inspection_digest IS OLD.inspection_digest AND NEW.issued_at IS OLD.issued_at AND NEW.expires_at IS OLD.expires_at
)
BEGIN SELECT RAISE(ABORT,'Invalid manual resume authorization transition'); END;
CREATE TRIGGER owner_manual_resume_authorization_audit_block_update
BEFORE UPDATE ON owner_manual_resume_authorization_audit BEGIN SELECT RAISE(ABORT,'Manual resume authorization audit is append-only'); END;
CREATE TRIGGER owner_manual_resume_authorization_audit_block_delete
BEFORE DELETE ON owner_manual_resume_authorization_audit BEGIN SELECT RAISE(ABORT,'Manual resume authorization audit is append-only'); END;
