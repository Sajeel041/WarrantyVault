import { randomBytes } from "node:crypto";
import { getAddress, isHexString, verifyMessage, ZeroAddress } from "ethers";
import type { NextRequest } from "next/server";
import { localChain } from "@/lib/blockchain";
import { EvidenceError, evidenceJson, requestOrigin } from "@/lib/server/evidence-http";

type Session = { address: string; origin: string; expiresAt: number };
type Challenge = Session & { message: string };
type AuthState = { challenges: Map<string, Challenge>; sessions: Map<string, Session> };
const state = globalThis as typeof globalThis & { warrantyVaultEvidenceAuth?: AuthState };
const auth = state.warrantyVaultEvidenceAuth ??= { challenges: new Map(), sessions: new Map() };
const sessionCookie = "wv_evidence_session";
const challengeLifetime = 5 * 60 * 1000;
const sessionSeconds = 15 * 60;

function checkedAddress(value: unknown) {
  try {
    if (typeof value !== "string") throw new Error();
    const address = getAddress(value);
    if (address !== ZeroAddress) return address;
  } catch { /* Invalid wallet address. */ }
  throw new EvidenceError(400, "Supply a valid wallet address.");
}

function makeRoom(records: Map<string, Session>) {
  const now = Date.now();
  for (const [id, record] of records) {
    if (record.expiresAt <= now) records.delete(id);
  }
  if (records.size >= 2048) throw new EvidenceError(429, "Too many wallet sign-in requests. Try again shortly.");
}

export function issueChallenge(request: NextRequest, value: unknown) {
  const origin = requestOrigin(request);
  const address = checkedAddress(value);
  const now = Date.now();
  const expiresAt = now + challengeLifetime;
  const nonce = randomBytes(16).toString("hex");
  const message = [
    `${new URL(origin).host} wants you to sign in with your Ethereum account:`, address, "",
    "Sign in to WarrantyVault private evidence.", "", `URI: ${origin}`, "Version: 1",
    `Chain ID: ${localChain.id}`, `Nonce: ${nonce}`, `Issued At: ${new Date(now).toISOString()}`,
    `Expiration Time: ${new Date(expiresAt).toISOString()}`,
  ].join("\n");
  makeRoom(auth.challenges);
  auth.challenges.set(nonce, { address, origin, expiresAt, message });
  return evidenceJson({ nonce, message });
}

export function verifyChallenge(request: NextRequest, nonce: unknown, signature: unknown) {
  const origin = requestOrigin(request);
  if (typeof nonce !== "string") throw new EvidenceError(401, "Start a wallet sign-in request.");
  const challenge = auth.challenges.get(nonce);
  if (!challenge || challenge.origin !== origin || challenge.expiresAt <= Date.now()) {
    throw new EvidenceError(401, "This wallet sign-in request expired. Start again in the app.");
  }
  let signer: string | null = null;
  if (typeof signature === "string" && (isHexString(signature, 65) || isHexString(signature, 64))) {
    try { signer = verifyMessage(challenge.message, signature); } catch { /* Invalid signature. */ }
  }
  if (signer !== challenge.address) throw new EvidenceError(401, "Sign the request with the connected wallet.");

  const previous = request.cookies.get(sessionCookie)?.value;
  if (previous && auth.sessions.get(previous)?.origin === origin) auth.sessions.delete(previous);
  makeRoom(auth.sessions);
  auth.challenges.delete(nonce);
  const session = randomBytes(32).toString("base64url");
  auth.sessions.set(session, { address: signer, origin, expiresAt: Date.now() + sessionSeconds * 1000 });
  const response = evidenceJson({ address: signer });
  response.cookies.set(sessionCookie, session, {
    httpOnly: true, sameSite: "strict", secure: origin.startsWith("https:"), path: "/api/evidence", maxAge: sessionSeconds,
  });
  return response;
}

export function evidenceActor(request: NextRequest) {
  const origin = requestOrigin(request, request.method !== "GET");
  const token = request.cookies.get(sessionCookie)?.value;
  const session = token ? auth.sessions.get(token) : undefined;
  const expectedAddress = request.headers.get("x-warrantyvault-wallet");
  if (!session || session.expiresAt <= Date.now() || session.origin !== origin || session.address.toLowerCase() !== expectedAddress?.toLowerCase()) {
    throw new EvidenceError(401, "Sign in with the connected wallet to access private evidence.");
  }
  return session.address;
}
