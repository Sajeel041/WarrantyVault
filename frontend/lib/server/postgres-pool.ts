import { createClaimDetailsPool } from "./claim-details-postgres.mjs";

let pool: ReturnType<typeof createClaimDetailsPool> | undefined;

export function getWarrantyVaultPool() {
  const url = process.env.WARRANTYVAULT_DATABASE_URL?.trim();
  if (url) return pool ??= createClaimDetailsPool(url);
}
