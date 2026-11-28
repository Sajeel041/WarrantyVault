import type { NextRequest } from "next/server";
import { issueChallenge, verifyChallenge } from "@/lib/server/evidence-auth";
import { EvidenceError, evidenceBodyJson, evidenceResponse, requestOrigin } from "@/lib/server/evidence-http";

export const runtime = "nodejs";

export function POST(request: NextRequest) {
  return evidenceResponse(async () => {
    requestOrigin(request);
    const input = await evidenceBodyJson(request);
    if (input.action === "challenge") return issueChallenge(request, input.address);
    if (input.action === "verify") return verifyChallenge(request, input.nonce, input.signature);
    throw new EvidenceError(400, "Start a wallet sign-in request.");
  });
}
