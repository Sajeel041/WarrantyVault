import { EventLog } from "ethers";
import { withVaultSnapshot } from "@/lib/blockchain";
import { ClaimStatus, CoverageStatus, formatBlockDate, readPassport, readPassportHistory, type Claim, type Passport } from "@/lib/passport";

export async function readArbiterDashboard(address: string) {
  return withVaultSnapshot(async ({ vault, block, fromBlock }) => {
    const atBlock = { blockTag: block.number };
    const [approved, fallbackDelay, registrations]: [boolean, bigint, Awaited<ReturnType<typeof vault.queryFilter>>] = await Promise.all([
      vault.approvedArbiters(address, atBlock), vault.FALLBACK_DELAY(atBlock),
      vault.queryFilter(vault.filters.DeviceRegistered(), fromBlock, block.number),
    ]);
    const ids = registrations.filter((event) => event instanceof EventLog)
      .filter(({ args }) => args.primaryArbiter === address || args.fallbackArbiter === address)
      .map(({ args }) => BigInt(args.tokenId));
    const records = await Promise.all(ids.reverse().map(async (id) => {
      const [passport, { claims, history }] = await Promise.all([
        readPassport(vault, id, block.number), readPassportHistory(vault, id, block.number),
      ]);
      const pending = claims.find((claim) => Number(claim.status) === ClaimStatus.Pending) ?? null;
      return { passport, claims, history, pending };
    }));
    return { approved, fallbackDelay, timestamp: BigInt(block.timestamp), records };
  });
}

export type ArbiterRecord = Awaited<ReturnType<typeof readArbiterDashboard>>["records"][number];

export function decisionRestriction(passport: Passport, claim: Claim, address: string, timestamp: bigint, fallbackDelay: bigint) {
  if (claim.claimant === address) return "A different assigned arbiter must decide a claim you filed.";
  if (passport.device.primaryArbiter === address) return null;
  if (passport.device.fallbackArbiter !== address) return "An assigned arbiter must decide this claim.";
  const eligibleAt = claim.filedAt + fallbackDelay;
  return timestamp < eligibleAt ? `Fallback review opens ${formatBlockDate(eligibleAt)}.` : null;
}

export function repairRestriction(passport: Passport, address: string) {
  if (passport.status === CoverageStatus.Cancelled) return "This registration was cancelled. Its repair history is archived.";
  if (passport.owner === address) return "A different assigned arbiter must record repairs on a device you own.";
  if (![passport.device.primaryArbiter, passport.device.fallbackArbiter].includes(address)) return "An assigned arbiter must record this repair.";
  return null;
}
