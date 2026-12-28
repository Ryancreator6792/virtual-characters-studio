-- Additive guard for canonical owner reconciliation approval expiry values.
-- Keep migration 0014 immutable; this migration protects existing databases
-- without rewriting previously applied migration history.

CREATE TRIGGER owner_reconciliation_approvals_canonical_expiry_insert
BEFORE INSERT ON owner_reconciliation_approvals
WHEN NOT (
  NEW.expires_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
  AND strftime('%Y-%m-%dT%H:%M:%fZ', NEW.expires_at) = NEW.expires_at
)
BEGIN
  SELECT RAISE(ABORT, 'Owner reconciliation approval expiry must be a canonical UTC timestamp');
END;

CREATE TRIGGER owner_reconciliation_approvals_canonical_expiry_update
BEFORE UPDATE OF expires_at ON owner_reconciliation_approvals
WHEN NOT (
  NEW.expires_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
  AND strftime('%Y-%m-%dT%H:%M:%fZ', NEW.expires_at) = NEW.expires_at
)
BEGIN
  SELECT RAISE(ABORT, 'Owner reconciliation approval expiry must be a canonical UTC timestamp');
END;
