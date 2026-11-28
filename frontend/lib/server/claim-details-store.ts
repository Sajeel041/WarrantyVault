import { randomBytes } from "node:crypto";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isFaultCategory, maxClaimDescriptionLength, type ClaimDetails } from "@/lib/claim-details";
import { createClaimDetailsPool, findPostgresClaimDetailsByContent, findPostgresClaimDetailsByHash, insertPostgresClaimDetails } from "./claim-details-postgres.mjs";
import { claimDetailsHash } from "./claim-details-record.mjs";
import { EvidenceError } from "@/lib/server/evidence-http";
import { privateStorageDirectory } from "@/lib/server/evidence-storage";

type ClaimLocation = {
  chainId: bigint;
  vaultAddress: string;
  passportId: bigint;
  claimant: string;
  evidenceHash: string;
};

const initialSchema = `
  CREATE TABLE IF NOT EXISTS claim_details (
    scope TEXT NOT NULL,
    details_hash TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    salt TEXT NOT NULL,
    PRIMARY KEY (scope, details_hash),
    UNIQUE (scope, category, description)
  ) STRICT;
  PRAGMA user_version = 1;
`;

function scopeKey(location: ClaimLocation) {
  return JSON.stringify([
    location.chainId.toString(), location.vaultAddress.toLowerCase(), location.passportId.toString(),
    location.claimant.toLowerCase(), location.evidenceHash,
  ]);
}

let claimDetailsPool: ReturnType<typeof createClaimDetailsPool> | undefined;

function getClaimDetailsPool() {
  const url = process.env.WARRANTYVAULT_DATABASE_URL?.trim();
  if (url) return claimDetailsPool ??= createClaimDetailsPool(url);
}

async function withSqliteClaimDatabase<T>(run: (database: DatabaseSync) => T) {
  const path = join(await privateStorageDirectory(), "claim-details.sqlite");
  try {
    const file = await open(path, "wx", 0o600);
    await file.close();
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
  }
  const database = new DatabaseSync(path);
  try {
    database.exec("PRAGMA busy_timeout = 5000;");
    const version = database.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0) database.exec(`BEGIN IMMEDIATE; ${initialSchema} COMMIT;`);
    else if (version !== 1) throw new Error("Unsupported claim details schema version.");
    return run(database);
  } finally {
    database.close();
  }
}

export function validateClaimDetails(form: FormData): ClaimDetails {
  const category = form.get("category");
  const raw = form.get("description");
  const description = typeof raw === "string" ? raw.trim() : "";
  if (!isFaultCategory(category)) throw new EvidenceError(400, "Choose a fault category.");
  if (!description || description.length > maxClaimDescriptionLength) {
    throw new EvidenceError(400, `Describe the fault in 1–${maxClaimDescriptionLength.toLocaleString("en-US")} characters.`);
  }
  return { category, description };
}

export async function stageClaimDetails(location: ClaimLocation, details: ClaimDetails) {
  const scope = scopeKey(location);
  const { category, description } = details;
  const salt = randomBytes(32).toString("hex");
  const hash = claimDetailsHash(scope, category, description, salt);
  const pool = getClaimDetailsPool();
  const saved = pool
    ? await stagePostgresClaimDetails(pool, { scope, details_hash: hash, category, description, salt })
    : await withSqliteClaimDatabase((database) => {
      database.prepare(`
        INSERT INTO claim_details (scope, details_hash, category, description, salt)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT (scope, category, description) DO NOTHING
      `).run(scope, hash, category, description, salt);
      return database.prepare(`
        SELECT details_hash, category, description, salt FROM claim_details
        WHERE scope = ? AND category = ? AND description = ?
      `).get(scope, category, description);
    });
  if (typeof saved?.salt !== "string" || saved.category !== category || saved.description !== description ||
      saved.details_hash !== claimDetailsHash(scope, category, description, saved.salt)) {
    throw new EvidenceError(409, "The stored claim details failed their integrity check.");
  }
  return saved.details_hash;
}

async function stagePostgresClaimDetails(
  pool: ReturnType<typeof createClaimDetailsPool>,
  row: Parameters<typeof insertPostgresClaimDetails>[1],
) {
  await insertPostgresClaimDetails(pool, row);
  // Read after the insert statement so a concurrent request's winning row is visible.
  return findPostgresClaimDetailsByContent(pool, row.scope, row.category, row.description);
}

export async function loadClaimDetails(location: ClaimLocation, hash: string): Promise<ClaimDetails> {
  const scope = scopeKey(location);
  const pool = getClaimDetailsPool();
  const saved = pool
    ? await findPostgresClaimDetailsByHash(pool, scope, hash)
    : await withSqliteClaimDatabase((database) => database.prepare(`
        SELECT category, description, salt FROM claim_details WHERE scope = ? AND details_hash = ?
      `).get(scope, hash));
  if (!saved) throw new EvidenceError(404, "The stored claim details are unavailable.");
  const { category, description, salt } = saved;
  if (!isFaultCategory(category) || typeof description !== "string" || typeof salt !== "string" ||
      claimDetailsHash(scope, category, description, salt) !== hash) {
    throw new EvidenceError(409, "The stored claim details failed their integrity check.");
  }
  return { category, description };
}
