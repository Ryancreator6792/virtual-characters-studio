-- Prevent one public key from being registered under multiple credential references.
-- Each credential registration must use distinct public-key material.
-- This stores only public-key fingerprints; private keys remain outside D1.

CREATE TRIGGER IF NOT EXISTS trg_agent_identity_credentials_unique_fingerprint
BEFORE INSERT ON agent_identity_credentials
WHEN EXISTS (
  SELECT 1
  FROM agent_identity_credentials
  WHERE public_key_fingerprint = NEW.public_key_fingerprint
)
BEGIN
  SELECT RAISE(ABORT, 'public-key fingerprint is already registered');
END;
