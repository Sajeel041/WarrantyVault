import { NextResponse } from "next/server";

export class EvidenceError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export function evidenceJson(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: privateHeaders });
}

export async function evidenceResponse(handle: () => Promise<Response>) {
  try {
    return await handle();
  } catch (error) {
    if (error instanceof EvidenceError) return evidenceJson({ error: error.message }, error.status);
    return evidenceJson({ error: "Private evidence is temporarily unavailable. Try again." }, 503);
  }
}

export function requestOrigin(request: Request, required = true) {
  const host = request.headers.get("host");
  const { protocol } = new URL(request.url);
  if (!host || !/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d{1,5})?$/i.test(host) || !["http:", "https:"].includes(protocol)) {
    throw new EvidenceError(403, "Open private evidence from the WarrantyVault app.");
  }
  // Next.js can normalize the request URL host to localhost on the Node server.
  const origin = new URL(`${protocol}//${host}`).origin;
  const suppliedOrigin = request.headers.get("origin");
  if (suppliedOrigin !== origin && (required || suppliedOrigin !== null)) {
    throw new EvidenceError(403, "Open private evidence from the WarrantyVault app.");
  }
  return origin;
}

export async function limitedBody(request: Pick<Request, "body" | "headers">, maxBytes: number) {
  if (Number(request.headers.get("content-length")) > maxBytes) throw new EvidenceError(413, "The upload exceeds the size limit.");
  const reader = request.body?.getReader();
  if (!reader) throw new EvidenceError(400, "A request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new EvidenceError(413, "The upload exceeds the size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function evidenceBodyJson(request: Request, maxBytes = 4096): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new EvidenceError(415, "Send a JSON request.");
  const bytes = await limitedBody(request, maxBytes);
  try {
    const decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error();
    return decoded;
  } catch {
    throw new EvidenceError(400, "Send a valid JSON request.");
  }
}

export async function evidenceForm(request: Request, maxBytes: number) {
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data;")) throw new EvidenceError(415, "Choose a file to upload.");
  const bytes = await limitedBody(request, maxBytes);
  try {
    return await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new EvidenceError(400, "The document upload could not be read.");
  }
}
