import { randomBytes } from "node:crypto";
import { getAddress, isHexString, verifyMessage, ZeroAddress } from "ethers";
import type { NextRequest } from "next/server";
import { vaultChain } from "@/lib/blockchain";
import {
  consumePostgresChallenge, maxWalletAuthRecords, readPostgresChallenge, readPostgresSession, savePostgresChallenge,
  walletAuthCapacityError, type EvidenceChallenge, type EvidenceSession,
} from "@/lib/server/evidence-auth-postgres";
import { EvidenceError, evidenceJson, requestOrigin } from "@/lib/server/evidence-http";
import { getWarrantyVaultPool } from "@/lib/server/postgres-pool";

type AuthState = { challenges: Map<string, EvidenceChallenge>; sessions: Map<string, EvidenceSession> };
const state = globalThis as typeof globalThis & { warrantyVaultEvidenceAuth?: AuthState };
const auth = state.warrantyVaultEvidenceAuth ??= { challenges: new Map(), sessions: new Map() };
const sessionCookie = "wv_evidence_session";
const challengeLifetime = 5 * 60 * 1000;
const sessionSeconds = 15 * 60;
const chainId = vaultChain.id.toString();

function checkedAddress(value: unknown) {
  try {
    if (typeof value !== "string") throw new Error();
    const address = getAddress(value);
    if (address !== ZeroAddress) return address;
  } catch { /* Invalid wallet address. */ }
  throw new EvidenceError(400, "Supply a valid wallet address.");
}

function makeRoom(records: Map<string, EvidenceSession>) {
  const now = Date.now();
  for (const [id, record] of records) {
    if (record.expiresAt <= now) records.delete(id);
  }
  if (records.size >= maxWalletAuthRecords) throw walletAuthCapacityError();
}

function expiredChallenge() {
  return new EvidenceError(401, "This wallet sign-in request expired. Start again in the app.");
}

function readLocalChallenge(nonce: string, origin: string) {
  const record = auth.challenges.get(nonce);
  if (record?.origin === origin && record.chainId === chainId && record.expiresAt > Date.now()) return record;
}

function presentedSessionToken(request: NextRequest) {
  const token = request.cookies.get(sessionCookie)?.value;
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) return token;
}

export async function issueChallenge(request: NextRequest, value: unknown) {
  const origin = requestOrigin(request);
  const address = checkedAddress(value);
  const now = Date.now();
  const expiresAt = now + challengeLifetime;
  const nonce = randomBytes(16).toString("hex");
  const message = [
    `${new URL(origin).host} wants you to sign in with your Ethereum account:`, address, "",
    "Sign in to WarrantyVault private evidence.", "", `URI: ${origin}`, "Version: 1",
    `Chain ID: ${chainId}`, `Nonce: ${nonce}`, `Issued At: ${new Date(now).toISOString()}`,
    `Expiration Time: ${new Date(expiresAt).toISOString()}`,
  ].join("\n");
  const challenge = { address, origin, chainId, expiresAt, message };
  const pool = getWarrantyVaultPool();
  if (pool) await savePostgresChallenge(pool, nonce, challenge);
  else {
    makeRoom(auth.challenges);
    auth.challenges.set(nonce, challenge);
  }
  return evidenceJson({ nonce, message });
}

export async function verifyChallenge(request: NextRequest, nonce: unknown, signature: unknown) {
  const origin = requestOrigin(request);
  if (typeof nonce !== "string") throw new EvidenceError(401, "Start a wallet sign-in request.");
  if (!/^[0-9a-f]{32}$/.test(nonce)) throw expiredChallenge();
  const pool = getWarrantyVaultPool();
  const challenge = pool ? await readPostgresChallenge(pool, nonce, origin, chainId) : readLocalChallenge(nonce, origin);
  if (!challenge) throw expiredChallenge();
  let signer: string | null = null;
  if (typeof signature === "string" && (isHexString(signature, 65) || isHexString(signature, 64))) {
    try { signer = verifyMessage(challenge.message, signature); } catch { /* Invalid signature. */ }
  }
  if (!signer || signer !== challenge.address) throw new EvidenceError(401, "Sign the request with the connected wallet.");

  const previous = presentedSessionToken(request);
  const token = randomBytes(32).toString("base64url");
  const session = { address: signer, origin, chainId, expiresAt: Date.now() + sessionSeconds * 1000 };
  if (pool) {
    if (!await consumePostgresChallenge(pool, nonce, challenge.message, token, previous, session)) throw expiredChallenge();
  } else {
    const replaced = previous ? auth.sessions.get(previous) : undefined;
    if (previous && replaced?.origin === origin && replaced.chainId === chainId) auth.sessions.delete(previous);
    makeRoom(auth.sessions);
    auth.challenges.delete(nonce);
    auth.sessions.set(token, session);
  }
  const response = evidenceJson({ address: signer });
  response.cookies.set(sessionCookie, token, {
    httpOnly: true, sameSite: "strict", secure: origin.startsWith("https:"), path: "/api/evidence", maxAge: sessionSeconds,
  });
  return response;
}

export async function evidenceActor(request: NextRequest) {
  const origin = requestOrigin(request, request.method !== "GET");
  const token = presentedSessionToken(request);
  const expectedAddress = request.headers.get("x-warrantyvault-wallet")?.toLowerCase();
  if (token && expectedAddress && /^0x[0-9a-f]{40}$/.test(expectedAddress)) {
    const pool = getWarrantyVaultPool();
    if (pool) {
      const session = await readPostgresSession(pool, token, origin, chainId, expectedAddress);
      if (session) return session.address;
    } else {
      const session = auth.sessions.get(token);
      if (session?.origin === origin && session.chainId === chainId && session.expiresAt > Date.now() &&
          session.address.toLowerCase() === expectedAddress) {
        return session.address;
      }
    }
  }
  throw new EvidenceError(401, "Sign in with the connected wallet to access private evidence.");
}
