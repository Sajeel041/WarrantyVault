import type { NextRequest } from "next/server";
import { maxEvidenceBytes, type EvidenceReference } from "@/lib/evidence";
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
    const { uploader, hash } = await resolveEvidence(address, reference);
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
      await authorizePassportUpload(uploader, evidenceId(search.get("passport")), kind);
      const form = await evidenceForm(request, maxEvidenceBytes + multipartOverhead);
      return evidenceJson({ hash: await saveEvidenceFile(uploader, await validateEvidenceFile(form.get("file"))) });
    }
    throw new EvidenceError(400, "Choose a registration, claim, or repair document.");
  });
}
