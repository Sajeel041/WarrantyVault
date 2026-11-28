import type { NextRequest } from "next/server";
import { vaultChain } from "@/lib/blockchain";
import { maxEvidenceBytes, type EvidenceReference } from "@/lib/evidence";
import { loadClaimDetails, stageClaimDetails, validateClaimDetails } from "@/lib/server/claim-details-store";
import { authorizePassportUpload, evidenceId, requireEvidenceSeller, resolveEvidence } from "@/lib/server/evidence-access";
import { evidenceActor } from "@/lib/server/evidence-auth";
import { EvidenceError, evidenceForm, evidenceJson, evidenceResponse, privateHeaders } from "@/lib/server/evidence-http";
import { loadEvidenceFile, saveEvidenceFile, validateEvidenceFile } from "@/lib/server/evidence-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const multipartOverhead = 32 * 1024;

function evidenceReference(search: URLSearchParams): EvidenceReference {
  const kind = search.get("kind");
  const passportId = evidenceId(search.get("passport"));
  if (kind === "inspection" || kind === "terms") return { kind, passportId };
  if (kind === "claim") return { kind, passportId, claimId: evidenceId(search.get("claim")) };
  if (kind === "repair") return { kind, passportId, recordNumber: evidenceId(search.get("record")) };
  throw new EvidenceError(400, "Choose a document on the passport.");
}

export function GET(request: NextRequest) {
  return evidenceResponse(async () => {
    const address = evidenceActor(request);
    const reference = evidenceReference(request.nextUrl.searchParams);
    const evidence = await resolveEvidence(address, reference);
    const { uploader, hash } = evidence;
    if (request.nextUrl.searchParams.get("view") === "details") {
      if (!("detailsHash" in evidence) || !evidence.detailsHash) throw new EvidenceError(404, "The stored claim details are unavailable.");
      const details = await loadClaimDetails({
        chainId: vaultChain.id, vaultAddress: evidence.vaultAddress, passportId: reference.passportId,
        claimant: uploader, evidenceHash: hash,
      }, evidence.detailsHash);
      return evidenceJson(details);
    }
    const file = await loadEvidenceFile(uploader, hash);
    return new Response(new Uint8Array(file.bytes), {
      headers: { ...privateHeaders, "Content-Type": file.type, "Content-Disposition": `attachment; filename="${reference.kind}.${file.extension}"` },
    });
  });
}

export function POST(request: NextRequest) {
  return evidenceResponse(async () => {
    const uploader = evidenceActor(request);
    const search = request.nextUrl.searchParams;
    const kind = search.get("kind");
    if (kind === "registration") {
      await requireEvidenceSeller(uploader);
      const form = await evidenceForm(request, 2 * maxEvidenceBytes + multipartOverhead);
      const [inspection, terms] = await Promise.all([
        validateEvidenceFile(form.get("inspection")), validateEvidenceFile(form.get("terms"), true),
      ]);
      const [inspectionHash, termsHash] = await Promise.all([saveEvidenceFile(uploader, inspection), saveEvidenceFile(uploader, terms)]);
      return evidenceJson({ inspectionHash, termsHash });
    }
    if (kind === "claim" || kind === "repair") {
      const passportId = evidenceId(search.get("passport"));
      const vaultAddress = await authorizePassportUpload(uploader, passportId, kind);
      const form = await evidenceForm(request, maxEvidenceBytes + multipartOverhead);
      const details = kind === "claim" ? validateClaimDetails(form) : null;
      const hash = await saveEvidenceFile(uploader, await validateEvidenceFile(form.get("file")));
      if (!details) return evidenceJson({ hash });
      const detailsHash = await stageClaimDetails({
        chainId: vaultChain.id, vaultAddress, passportId, claimant: uploader, evidenceHash: hash,
      }, details);
      return evidenceJson({ hash, detailsHash });
    }
    throw new EvidenceError(400, "Choose a registration, claim, or repair document.");
  });
}
