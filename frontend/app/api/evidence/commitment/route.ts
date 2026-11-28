import type { NextRequest } from "next/server";
import { requireEvidenceSeller } from "@/lib/server/evidence-access";
import { evidenceActor } from "@/lib/server/evidence-auth";
import { evidenceBodyJson, evidenceJson, evidenceResponse } from "@/lib/server/evidence-http";
import { deviceCommitment } from "@/lib/server/evidence-storage";

export const runtime = "nodejs";

export function POST(request: NextRequest) {
  return evidenceResponse(async () => {
    const seller = await evidenceActor(request);
    await requireEvidenceSeller(seller);
    const input = await evidenceBodyJson(request);
    return evidenceJson({ commitment: await deviceCommitment(input.imei) });
  });
}
