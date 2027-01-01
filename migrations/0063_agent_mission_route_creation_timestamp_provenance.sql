-- Enforce canonical UTC creation timestamps for durable mission routes.
-- Route journal records are append-only audit evidence and require stable time provenance.

CREATE TRIGGER IF NOT EXISTS trg_agent_mission_route_journal_creation_timestamp
BEFORE INSERT ON agent_mission_route_journal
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
BEGIN
  SELECT RAISE(ABORT, 'mission route creation timestamp is invalid');
END;
