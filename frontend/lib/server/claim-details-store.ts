import { createHash, randomBytes } from "node:crypto";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isFaultCategory, maxClaimDescriptionLength, type ClaimDetails } from "@/lib/claim-details";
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

function commitDetails(scope: string, details: ClaimDetails, salt: string) {
  const payload = JSON.stringify(["warrantyvault:claim-details:v1", scope, details.category, details.description, salt]);
  return `0x${createHash("sha256").update(payload).digest("hex")}`;
}

async function withClaimDatabase<T>(run: (database: DatabaseSync) => T) {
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

export function stageClaimDetails(location: ClaimLocation, details: ClaimDetails) {
  const scope = scopeKey(location);
  const { category, description } = details;
  const salt = randomBytes(32).toString("hex");
  return withClaimDatabase((database) => {
    database.prepare(`
      INSERT INTO claim_details (scope, details_hash, category, description, salt)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (scope, category, description) DO NOTHING
    `).run(scope, commitDetails(scope, details, salt), category, description, salt);
    const saved = database.prepare(`
      SELECT details_hash, salt FROM claim_details WHERE scope = ? AND category = ? AND description = ?
    `).get(scope, category, description);
    if (typeof saved?.salt !== "string" || saved.details_hash !== commitDetails(scope, details, saved.salt)) {
      throw new EvidenceError(409, "The stored claim details failed their integrity check.");
    }
    return saved.details_hash;
  });
}

export function loadClaimDetails(location: ClaimLocation, hash: string): Promise<ClaimDetails> {
  const scope = scopeKey(location);
  return withClaimDatabase((database) => {
    const saved = database.prepare(`
      SELECT category, description, salt FROM claim_details WHERE scope = ? AND details_hash = ?
    `).get(scope, hash);
    if (!saved) throw new EvidenceError(404, "The stored claim details are unavailable.");
    const { category, description, salt } = saved;
    if (!isFaultCategory(category) || typeof description !== "string" || typeof salt !== "string" ||
        commitDetails(scope, { category, description }, salt) !== hash) {
      throw new EvidenceError(409, "The stored claim details failed their integrity check.");
    }
    return { category, description };
  });
}
