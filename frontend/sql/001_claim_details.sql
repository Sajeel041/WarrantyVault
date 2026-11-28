BEGIN;

CREATE SCHEMA IF NOT EXISTS warrantyvault_private;
REVOKE ALL ON SCHEMA warrantyvault_private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS warrantyvault_private.claim_details (
  scope TEXT NOT NULL,
  details_hash TEXT NOT NULL CHECK (length(details_hash) = 66),
  category TEXT NOT NULL,
  description BYTEA NOT NULL,
  salt TEXT NOT NULL CHECK (length(salt) = 64),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  PRIMARY KEY (scope, details_hash),
  UNIQUE (scope, content_hash)
);

REVOKE ALL ON TABLE warrantyvault_private.claim_details FROM PUBLIC;
ALTER TABLE warrantyvault_private.claim_details ENABLE ROW LEVEL SECURITY;

COMMIT;
