-- Reject blank idempotency and reason attribution in delegation handoffs.
-- Both values are required to preserve replay protection and auditable intent.

CREATE TRIGGER IF NOT EXISTS trg_agent_delegation_handoff_attribution_nonblank
BEFORE INSERT ON agent_delegation_handoff_journal
WHEN length(trim(NEW.idempotency_key, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
  OR length(trim(NEW.reason_code, char(9) || char(10) || char(11) || char(12) || char(13) || ' ')) = 0
BEGIN
  SELECT RAISE(ABORT, 'delegation handoff attribution fields must be nonblank');
END;
