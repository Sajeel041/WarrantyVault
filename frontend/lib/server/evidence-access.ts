import { isError } from "ethers";
import { repairRestriction } from "@/lib/arbiter";
import { deploymentError, diagnosisClaimsEnabled, vaultChain, withVaultSnapshot, type VaultSnapshot } from "@/lib/blockchain";
import type { EvidenceReference } from "@/lib/evidence";
import { CoverageStatus, readPassport, type Claim } from "@/lib/passport";
import { isPassportId } from "@/lib/passport-id";
import { EvidenceError } from "@/lib/server/evidence-http";

export function evidenceId(value: string | null) {
  if (!value || !isPassportId(value)) throw new EvidenceError(400, "Enter a valid passport or record ID.");
  return BigInt(value);
}

function missingEvidence() {
  return new EvidenceError(404, `The referenced document was not found on ${vaultChain.name}.`);
}

async function withEvidenceVault<T>(read: (snapshot: VaultSnapshot) => Promise<T>) {
  if (deploymentError) throw new EvidenceError(503, deploymentError);
  try {
    return await withVaultSnapshot(read, process.env.WARRANTYVAULT_RPC_URL?.trim() || undefined);
  } catch (error) {
    if (isError(error, "CALL_EXCEPTION") && ["PassportNotFound", "ClaimNotFound"].includes(error.revert?.name ?? "")) throw missingEvidence();
    throw error;
  }
}

export function requireEvidenceSeller(address: string) {
  return withEvidenceVault(async ({ vault, block }) => {
    if (!await vault.approvedSellers(address, { blockTag: block.number })) {
      throw new EvidenceError(403, "An approved seller wallet is required.");
    }
  });
}

export function authorizePassportUpload(address: string, passportId: bigint, kind: "claim" | "repair") {
  return withEvidenceVault(async ({ vault, block }) => {
    const passport = await readPassport(vault, passportId, block.number);
    if (kind === "repair") {
      const restriction = repairRestriction(passport, address);
      if (restriction) throw new EvidenceError(403, restriction);
    } else {
      if (!diagnosisClaimsEnabled) throw new EvidenceError(409, "New claims require the diagnosis-enabled vault.");
      if (passport.owner !== address) throw new EvidenceError(403, "The passport holder can upload new claim evidence.");
      if (passport.status !== CoverageStatus.Active || passport.device.pendingClaimId !== 0n) {
        throw new EvidenceError(409, "New claim evidence requires active coverage with no pending claim.");
      }
    }
    return await vault.getAddress();
  });
}

export function resolveEvidence(address: string, reference: EvidenceReference) {
  return withEvidenceVault(async ({ vault, block }) => {
    const { passportId, kind } = reference;
    const { device, owner } = await readPassport(vault, passportId, block.number);
    const assigned = address === device.primaryArbiter || address === device.fallbackArbiter;
    const forbidden = () => new EvidenceError(403, "This wallet cannot open that document.");
    if (kind === "claim") {
      const claim: Claim = await vault.getClaim(reference.claimId, { blockTag: block.number });
      if (claim.tokenId !== passportId) throw missingEvidence();
      if (!assigned && address !== claim.claimant) throw forbidden();
      return { uploader: claim.claimant, hash: claim.evidenceHash, detailsHash: claim.detailsHash, vaultAddress: await vault.getAddress() };
    }
    if (!assigned && address !== owner && address !== device.seller) throw forbidden();
    if (kind === "repair") {
      const records: { arbiter: string; recordHash: string }[] = await vault.getHistory(passportId, { blockTag: block.number });
      if (reference.recordNumber > BigInt(records.length)) throw missingEvidence();
      const record = records[Number(reference.recordNumber - 1n)];
      return { uploader: record.arbiter, hash: record.recordHash };
    }
    return { uploader: device.seller, hash: kind === "inspection" ? device.inspectionHash : device.termsHash };
  });
}
