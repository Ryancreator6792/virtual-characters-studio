-- Enforce canonical creation provenance at the durable agent identity SQL boundary.
-- Readback validation remains defense in depth; malformed provenance must not be stored.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_registry_creation_provenance
BEFORE INSERT ON agent_identity_registry
WHEN NOT (
  (
    length(NEW.created_at) = 20
    AND substr(NEW.created_at, 1, 19) GLOB
      '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]'
    AND substr(NEW.created_at, 20, 1) = 'Z'
  )
  OR
  (
    length(NEW.created_at) BETWEEN 22 AND 24
    AND substr(NEW.created_at, 1, 19) GLOB
      '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]'
    AND substr(NEW.created_at, 20, 1) = '.'
    AND substr(NEW.created_at, 21, length(NEW.created_at) - 21) NOT GLOB '*[^0-9]*'
    AND length(NEW.created_at) - 21 BETWEEN 1 AND 3
    AND substr(NEW.created_at, -1, 1) = 'Z'
  )
)
OR date(julianday(substr(NEW.created_at, 1, 10))) IS NULL
OR substr(NEW.created_at, 1, 10) != date(julianday(substr(NEW.created_at, 1, 10)))
OR CAST(substr(NEW.created_at, 12, 2) AS INTEGER) NOT BETWEEN 0 AND 23
OR CAST(substr(NEW.created_at, 15, 2) AS INTEGER) NOT BETWEEN 0 AND 59
OR CAST(substr(NEW.created_at, 18, 2) AS INTEGER) NOT BETWEEN 0 AND 59
OR length(trim(
  NEW.created_by,
  char(9) || char(10) || char(11) || char(12) || char(13) || ' '
)) = 0
BEGIN
  SELECT RAISE(ABORT, 'agent identity creation provenance is invalid');
END;
