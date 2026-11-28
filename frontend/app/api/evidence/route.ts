import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { vaultChain } from "@/lib/blockchain";
import { maxEvidenceBytes, type EvidenceReference } from "@/lib/evidence";
import { loadClaimDetails, stageClaimDetails, validateClaimDetails } from "@/lib/server/claim-details-store";
import { authorizePassportUpload, evidenceId, requireEvidenceSeller, resolveEvidence } from "@/lib/server/evidence-access";
import { evidenceActor } from "@/lib/server/evidence-auth";
import { EvidenceError, evidenceBodyJson, evidenceForm, evidenceJson, evidenceResponse, privateHeaders } from "@/lib/server/evidence-http";
import { finishSupabaseEvidence, loadEvidenceFile, saveEvidenceFile, signedEvidenceDownload, validateEvidenceFile } from "@/lib/server/evidence-storage";
import { getSupabaseEvidenceStore } from "@/lib/server/evidence-supabase.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const multipartOverhead = 32 * 1024;
const uploadMetadataLimit = 16 * 1024;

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
    const address = await evidenceActor(request);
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
    const cloud = getSupabaseEvidenceStore();
    if (cloud) return evidenceJson(await signedEvidenceDownload(cloud, uploader, hash));
    const file = await loadEvidenceFile(uploader, hash);
    return new Response(new Uint8Array(file.bytes), {
      headers: { ...privateHeaders, "Content-Type": file.type, "Content-Disposition": `attachment; filename="${reference.kind}.${file.extension}"` },
    });
  });
}

function uploadHash(value: unknown) {
  if (typeof value !== "string" || !/^0x[0-9a-f]{64}$/.test(value)) {
    throw new EvidenceError(400, "Supply the SHA-256 hash of the selected document.");
  }
  return value;
}

async function hostedUpload(request: NextRequest, uploader: string, action: string) {
  const cloud = getSupabaseEvidenceStore();
  if (action === "prepare" && !cloud) return evidenceJson({ uploadId: null });
  if (!cloud) throw new EvidenceError(503, "Hosted evidence storage is unavailable.");
  if (action !== "prepare" && action !== "finish") throw new EvidenceError(400, "Choose an evidence upload action.");

  const search = request.nextUrl.searchParams;
  const kind = search.get("kind");
  if (kind !== "registration" && kind !== "claim" && kind !== "repair") {
    throw new EvidenceError(400, "Choose a registration, claim, or repair document.");
  }
  let scope: { passportId: bigint; vaultAddress: string } | undefined;
  if (kind === "registration") await requireEvidenceSeller(uploader);
  else {
    const passportId = evidenceId(search.get("passport"));
    scope = { passportId, vaultAddress: await authorizePassportUpload(uploader, passportId, kind) };
  }

  const fields = kind === "registration" ? ["inspection", "terms"] as const : ["file"] as const;
  const base = `staging/${uploader.slice(2).toLowerCase()}/${kind}/${scope?.passportId ?? "new"}`;
  if (action === "prepare") {
    const uploadId = randomBytes(16).toString("hex");
    const links = await Promise.all(fields.map(async (field) => [field, await cloud.uploadUrl(`${base}/${uploadId}/${field}`)]));
    return evidenceJson({ uploadId, links: Object.fromEntries(links) });
  }

  const input = await evidenceBodyJson(request, uploadMetadataLimit);
  if (typeof input.uploadId !== "string" || !/^[0-9a-f]{32}$/.test(input.uploadId)) {
    throw new EvidenceError(400, "Start a new evidence upload.");
  }
  const paths = fields.map((field) => `${base}/${input.uploadId}/${field}`);
  const hashes = fields.map((field) => uploadHash(input[field]));
  const claimForm = new FormData();
  if (typeof input.category === "string") claimForm.set("category", input.category);
  if (typeof input.description === "string") claimForm.set("description", input.description);
  const details = kind === "claim" ? validateClaimDetails(claimForm) : null;
  const saved = await Promise.all(paths.map((path, index) =>
    finishSupabaseEvidence(cloud, uploader, path, hashes[index], fields[index] === "terms")));
  const detailsHash = details && scope ? await stageClaimDetails({
    ...scope, chainId: vaultChain.id, claimant: uploader, evidenceHash: saved[0],
  }, details) : undefined;
  await cloud.remove(paths).then((response) => response.body?.cancel()).catch(() => undefined);
  if (kind === "registration") return evidenceJson({ inspectionHash: saved[0], termsHash: saved[1] });
  return evidenceJson({ hash: saved[0], detailsHash });
}

export function POST(request: NextRequest) {
  return evidenceResponse(async () => {
    const uploader = await evidenceActor(request);
    const search = request.nextUrl.searchParams;
    const action = search.get("action");
    if (action) return hostedUpload(request, uploader, action);
    if (getSupabaseEvidenceStore()) throw new EvidenceError(400, "Start a signed evidence upload first.");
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
