import { loadEnvFile } from "node:process";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { claimDetailsHash } from "../lib/server/claim-details-record.mjs";

class MigrationError extends Error {}

function readClaimDetails(sqlitePath) {
  let database;
  try {
    database = new DatabaseSync(sqlitePath, { readOnly: true });
    if (database.prepare("PRAGMA user_version").get()?.user_version !== 1) {
      throw new MigrationError("The source must use WarrantyVault claim details schema version 1.");
    }

    const rows = database.prepare(`
      SELECT scope, details_hash, category, description, salt
      FROM claim_details
      ORDER BY scope, details_hash
    `).all();

    for (const [index, row] of rows.entries()) {
      const { scope, details_hash: detailsHash, category, description, salt } = row;
      if (
        typeof scope !== "string" || typeof category !== "string" || typeof description !== "string" ||
        typeof salt !== "string" || !/^[0-9a-f]{64}$/.test(salt) ||
        detailsHash !== claimDetailsHash(scope, category, description, salt)
      ) {
        throw new MigrationError(`SQLite record ${index + 1} failed its claim commitment check.`);
      }
    }
    return rows;
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    throw new MigrationError("Unable to read the SQLite claim database. Check the source path and schema.");
  } finally {
    database?.close();
  }
}

function databaseUrl() {
  if (process.env.WARRANTYVAULT_DATABASE_URL === undefined) {
    try {
      loadEnvFile(fileURLToPath(new URL("../.env.local", import.meta.url)));
    } catch (error) {
      if (error?.code !== "ENOENT") throw new MigrationError("Unable to load frontend/.env.local.");
    }
  }
  const url = process.env.WARRANTYVAULT_DATABASE_URL?.trim();
  if (!url) throw new MigrationError("Set WARRANTYVAULT_DATABASE_URL before importing claim details.");
  return url;
}

async function importClaimDetails(url, rows) {
  const {
    createClaimDetailsPool, findPostgresClaimDetailsByContent, insertPostgresClaimDetails,
  } = await import("../lib/server/claim-details-postgres.mjs");
  const pool = createClaimDetailsPool(url);
  let client;
  let inserted = 0;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    try {
      for (const [index, row] of rows.entries()) {
        if (await insertPostgresClaimDetails(client, row)) {
          inserted++;
          continue;
        }
        const existing = await findPostgresClaimDetailsByContent(client, row.scope, row.category, row.description);
        if (
          !existing || existing.details_hash !== row.details_hash || existing.salt !== row.salt ||
          existing.category !== row.category || existing.description !== row.description
        ) {
          throw new MigrationError(`Postgres record ${index + 1} conflicts with the SQLite claim commitment.`);
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
    return { inserted, unchanged: rows.length - inserted };
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    if (error?.code === "42P01") {
      throw new MigrationError("The Postgres claim table is unavailable. Apply frontend/sql/001_claim_details.sql first.");
    }
    throw new MigrationError("Postgres import failed. Check the database connection, schema, and permissions.");
  } finally {
    client?.release();
    await pool.end();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const paths = args.filter((arg) => !arg.startsWith("--"));
  if (paths.length !== 1 || args.length !== (check ? 2 : 1)) {
    throw new MigrationError("Usage: node frontend/scripts/migrate-claim-details.mjs <claim-details.sqlite> [--check]");
  }

  const rows = readClaimDetails(paths[0]);
  if (check) {
    console.log(`Verified ${rows.length} SQLite claim record(s).`);
    return;
  }

  const { inserted, unchanged } = await importClaimDetails(databaseUrl(), rows);
  console.log(`Verified ${rows.length} claim record(s). Inserted ${inserted}. Already present ${unchanged}.`);
}

main().catch((error) => {
  console.error(error instanceof MigrationError ? error.message : "The claim details migration could not finish.");
  process.exitCode = 1;
});
