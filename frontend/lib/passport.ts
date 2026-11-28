import { formatUnits, isError, type Contract } from "ethers";
import { withVaultSnapshot } from "@/lib/blockchain";

export enum CoverageStatus { Funded, Active, Exhausted, Expired, Cancelled }
export enum ClaimStatus { None, Pending, Approved, Rejected }

export const coverageLabels = ["Funded", "Active", "Exhausted", "Expired", "Cancelled"];
export const claimLabels = ["Unknown", "Pending", "Approved", "Rejected"];
const grades = ["Unspecified", "A", "B", "C"];

type Device = {
  model: string;
  grade: bigint;
  seller: string;
  primaryArbiter: string;
  fallbackArbiter: string;
  inspectionHash: string;
  termsHash: string;
  warrantyDurationSeconds: bigint;
  activatedAt: bigint;
  expiresAt: bigint;
  initialReserve: bigint;
  reserveRemaining: bigint;
  pendingClaimId: bigint;
};

export type Passport = { id: bigint; device: Device; owner: string; status: CoverageStatus };

export type Claim = {
  id: bigint;
  tokenId: bigint;
  claimant: string;
  evidenceHash: string;
  detailsHash?: string;
  filedAt: bigint;
  status: bigint;
  eligibleRepairCost?: bigint;
  approvedAmount: bigint;
  decisionHash: string;
  resolvedBy: string;
  resolvedAt: bigint;
};

type ServiceRecord = { recordHash: string; arbiter: string; recordedAt: bigint };
export type PassportHistory = { claims: readonly Claim[]; history: readonly ServiceRecord[] };

export function formatMockUsdc(amount: bigint) {
  return `${formatUnits(amount, 6)} mUSDC`;
}

export function formatGrade(grade: bigint) {
  return grades[Number(grade)] ?? grades[0];
}

export function formatBlockDate(timestamp: bigint) {
  if (timestamp === 0n) return "—";
  const date = new Date(Number(timestamp * 1_000n));
  if (Number.isNaN(date.getTime())) return `${timestamp} (Unix seconds)`;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export async function readPassport(vault: Contract, id: bigint, blockTag: number): Promise<Passport> {
  const [device, owner, status]: [Device, string, bigint] = await vault.getPassport(id, { blockTag });
  return { id, device, owner, status: Number(status) as CoverageStatus };
}

export async function readPassportHistory(vault: Contract, id: bigint, blockTag: number): Promise<PassportHistory> {
  const [claims, history] = await Promise.all([vault.getClaims(id, { blockTag }), vault.getHistory(id, { blockTag })]);
  return { claims, history };
}

export async function readPublicPassport(id: bigint) {
  return withVaultSnapshot(async ({ vault, block }) => {
    let passport: Passport;
    try {
      passport = await readPassport(vault, id, block.number);
    } catch (error) {
      if (isError(error, "CALL_EXCEPTION") && error.revert?.name === "PassportNotFound") return null;
      throw error;
    }
    return { passport, ...await readPassportHistory(vault, id, block.number), blockNumber: block.number };
  });
}
