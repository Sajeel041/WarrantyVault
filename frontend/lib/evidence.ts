import type { Passport, PassportHistory } from "@/lib/passport";

export const evidenceFileAccept = ".pdf,.png,.jpg,.jpeg,.webp,.txt";
export const maxEvidenceBytes = 5 * 1024 * 1024;

export type EvidenceReference = { passportId: bigint } & (
  | { kind: "inspection" | "terms" }
  | { kind: "claim"; claimId: bigint }
  | { kind: "repair"; recordNumber: bigint }
);

export type EvidenceProof = { id: string; label: string; hash: string; reference: EvidenceReference };

export function evidenceProofs(passport: Passport, claims: PassportHistory["claims"] = [], history: PassportHistory["history"] = []): EvidenceProof[] {
  const passportId = passport.id;
  return [
    { id: "terms", label: "Warranty terms", hash: passport.device.termsHash, reference: { kind: "terms", passportId } },
    { id: "inspection", label: "Inspection document", hash: passport.device.inspectionHash, reference: { kind: "inspection", passportId } },
    ...claims.map((claim): EvidenceProof => ({
      id: `claim-${claim.id}`, label: `Claim #${claim.id} evidence`, hash: claim.evidenceHash,
      reference: { kind: "claim", passportId, claimId: claim.id },
    })),
    ...history.map((record, index): EvidenceProof => ({
      id: `repair-${index + 1}`, label: `Repair record #${index + 1}`, hash: record.recordHash,
      reference: { kind: "repair", passportId, recordNumber: BigInt(index + 1) },
    })),
  ];
}
