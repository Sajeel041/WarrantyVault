BEGIN;

CREATE SCHEMA IF NOT EXISTS warrantyvault_private;
REVOKE ALL ON SCHEMA warrantyvault_private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS warrantyvault_private.wallet_challenges (
  nonce TEXT PRIMARY KEY CHECK (nonce ~ '^[0-9a-f]{32}$'),
  address TEXT NOT NULL,
  origin TEXT NOT NULL,
  chain_id BIGINT NOT NULL CHECK (chain_id > 0),
  message TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS warrantyvault_private.wallet_sessions (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  address TEXT NOT NULL,
  origin TEXT NOT NULL,
  chain_id BIGINT NOT NULL CHECK (chain_id > 0),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS wallet_challenges_expiry ON warrantyvault_private.wallet_challenges (expires_at);
CREATE INDEX IF NOT EXISTS wallet_sessions_expiry ON warrantyvault_private.wallet_sessions (expires_at);

REVOKE ALL ON TABLE warrantyvault_private.wallet_challenges, warrantyvault_private.wallet_sessions FROM PUBLIC;
ALTER TABLE warrantyvault_private.wallet_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE warrantyvault_private.wallet_sessions ENABLE ROW LEVEL SECURITY;

COMMIT;
