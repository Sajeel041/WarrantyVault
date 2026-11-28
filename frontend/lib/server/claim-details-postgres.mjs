import { Pool } from "pg";
import { claimDetailsContentHash } from "./claim-details-record.mjs";

/**
 * @typedef {object} ClaimDetailsRow
 * @property {string} details_hash
 * @property {string} category
 * @property {string} description
 * @property {string} salt
 */

/** @typedef {Pick<import("pg").Pool, "query"> | Pick<import("pg").PoolClient, "query">} Database */

/** @param {string} connectionString */
export function createClaimDetailsPool(connectionString) {
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error("WARRANTYVAULT_DATABASE_URL must be a PostgreSQL connection string.");
  }
  // The pool supplies the TLS settings. pg otherwise lets URI SSL options replace them.
  for (const name of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(name);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const ca = process.env.WARRANTYVAULT_DATABASE_CA_CERT?.trim() || undefined;
  const pool = new Pool({
    connectionString: url.href,
    ssl: local ? false : { rejectUnauthorized: true, ca },
    max: 1,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
    allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("An idle claim database connection closed unexpectedly."));
  return pool;
}

/**
 * @param {Database} database
 * @param {ClaimDetailsRow & {scope: string}} row
 */
export async function insertPostgresClaimDetails(database, row) {
  // The fixed-size fingerprint keeps long, multibyte descriptions out of the unique index.
  const result = await database.query(
    `INSERT INTO warrantyvault_private.claim_details (scope, details_hash, category, description, salt, content_hash)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (scope, content_hash) DO NOTHING`,
    [row.scope, row.details_hash, row.category, Buffer.from(row.description, "utf8"), row.salt,
      claimDetailsContentHash(row.category, row.description)],
  );
  return result.rowCount === 1;
}

/**
 * @param {(Omit<ClaimDetailsRow, "description"> & {description: Buffer}) | undefined} row
 * @returns {ClaimDetailsRow | undefined}
 */
function decodeRow(row) {
  if (!row) return undefined;
  return { ...row, description: row.description.toString("utf8") };
}

/**
 * @param {Database} database
 * @param {string} scope
 * @param {string} category
 * @param {string} description
 */
export async function findPostgresClaimDetailsByContent(database, scope, category, description) {
  const { rows } = await database.query(
    `SELECT details_hash, category, description, salt
     FROM warrantyvault_private.claim_details WHERE scope = $1 AND content_hash = $2`,
    [scope, claimDetailsContentHash(category, description)],
  );
  return decodeRow(rows[0]);
}

/**
 * @param {Database} database
 * @param {string} scope
 * @param {string} hash
 */
export async function findPostgresClaimDetailsByHash(database, scope, hash) {
  const { rows } = await database.query(
    `SELECT details_hash, category, description, salt
     FROM warrantyvault_private.claim_details WHERE scope = $1 AND details_hash = $2`,
    [scope, hash],
  );
  return decodeRow(rows[0]);
}
