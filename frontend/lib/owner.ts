import { EventLog } from "ethers";
import { diagnosisClaimsEnabled, withVaultSnapshot } from "@/lib/blockchain";
import { CoverageStatus, readPassport, readPassportHistory, type Passport } from "@/lib/passport";

export async function readOwnerDashboard(address: string) {
  return withVaultSnapshot(async ({ vault, block, fromBlock }) => {
    const received = await vault.queryFilter(vault.filters.Transfer(null, address), fromBlock, block.number);
    const ids = new Set(received.filter((event) => event instanceof EventLog).map((event) => BigInt(event.args.tokenId)));
    const records = await Promise.all([...ids].reverse().map(async (id) => {
      const passport = await readPassport(vault, id, block.number);
      if (passport.owner !== address) return null;
      return { passport, ...await readPassportHistory(vault, id, block.number) };
    }));
    return { records: records.filter((record) => record !== null), timestamp: BigInt(block.timestamp) };
  });
}

export type OwnedPassport = Awaited<ReturnType<typeof readOwnerDashboard>>["records"][number];

export function claimRestriction(passport: Passport) {
  if (!diagnosisClaimsEnabled) return "New claims require the diagnosis-enabled vault.";
  if (passport.device.pendingClaimId !== 0n) return "Wait for the pending claim to be resolved before filing another.";
  if (passport.status === CoverageStatus.Funded) return "The seller must activate the warranty before you can file a claim.";
  if (passport.status === CoverageStatus.Expired) return "The warranty has expired. New claims are closed.";
  if (passport.status === CoverageStatus.Exhausted) return "The repair reserve has been used in full.";
  return null;
}

export function transferRestriction(passport: Passport) {
  if (passport.status === CoverageStatus.Funded) return "The seller must activate this warranty before a passport transfer.";
  if (passport.device.pendingClaimId !== 0n) return "A pending claim locks passport transfers until the claim is resolved.";
  return null;
}

export function remainingWarrantyDays(passport: Passport, timestamp: bigint) {
  if (passport.device.expiresAt === 0n) return "Starts on activation";
  const seconds = passport.device.expiresAt - timestamp;
  const days = seconds <= 0n ? 0n : (seconds + 86_399n) / 86_400n;
  return `${days} ${days === 1n ? "day" : "days"}`;
}
