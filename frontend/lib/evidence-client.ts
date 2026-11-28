"use client";

import { isHexString, ZeroHash } from "ethers";
import { vaultChain, readWalletSession, withWalletSigner } from "@/lib/blockchain";
import type { ClaimDetails } from "@/lib/claim-details";
import { maxEvidenceBytes, type EvidenceProof } from "@/lib/evidence";
import { hashLocalFile } from "@/lib/vault-inputs";

const endpoint = "/api/evidence";

async function responseError(response: Response) {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return new Error(body?.error ?? "Private evidence could not be loaded. Try again from the dashboard.");
}

async function activeWallet(address: string) {
  const wallet = window.ethereum;
  if (!wallet) throw new Error("Connect a browser wallet to access private evidence.");
  const current = await readWalletSession(wallet);
  if (current.address !== address || current.chainId !== vaultChain.id) {
    throw new Error(`Select the same wallet on ${vaultChain.name} to continue.`);
  }
  return wallet;
}

function jsonPost(value: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value), cache: "no-store" };
}

async function signIn(address: string) {
  const wallet = await activeWallet(address);
  const challenge = await fetch(`${endpoint}/session`, jsonPost({ action: "challenge", address }));
  if (!challenge.ok) throw await responseError(challenge);
  const { nonce, message }: { nonce: string; message: string } = await challenge.json();
  const signature = await withWalletSigner(wallet, address, (signer) => signer.signMessage(message));
  await activeWallet(address);
  const verified = await fetch(`${endpoint}/session`, jsonPost({ action: "verify", nonce, signature }));
  if (!verified.ok) throw await responseError(verified);
}

async function requestEvidence(path: string, address: string, init: RequestInit = {}) {
  await activeWallet(address);
  const headers = new Headers(init.headers);
  headers.set("x-warrantyvault-wallet", address);
  const send = () => fetch(`${endpoint}${path}`, { ...init, headers, cache: "no-store", credentials: "same-origin" });
  let response = await send();
  if (response.status === 401) {
    await signIn(address);
    await activeWallet(address);
    response = await send();
  }
  if (!response.ok) throw await responseError(response);
  return response;
}

export async function requestDeviceCommitment(address: string, imei: string) {
  const response = await requestEvidence("/commitment", address, jsonPost({ imei }));
  const { commitment }: { commitment: string } = await response.json();
  return commitment;
}

export async function storeRegistrationEvidence(address: string, inspection: File, terms: string, expected: { inspectionHash: string; termsHash: string }) {
  const form = new FormData();
  form.set("inspection", inspection);
  form.set("terms", new Blob([terms], { type: "text/plain" }), "warranty-terms.txt");
  const response = await requestEvidence("?kind=registration", address, { method: "POST", body: form });
  const saved: { inspectionHash: string; termsHash: string } = await response.json();
  if (saved.inspectionHash !== expected.inspectionHash || saved.termsHash !== expected.termsHash) {
    throw new Error("The stored documents did not match the selected documents. Select them again and retry.");
  }
}

async function uploadPassportEvidence(address: string, kind: "claim" | "repair", passportId: bigint, file: File, details?: ClaimDetails) {
  if (file.size > maxEvidenceBytes) throw new Error("Each document must be 5 MiB or smaller.");
  const hash = await hashLocalFile(file);
  const form = new FormData();
  form.set("file", file);
  if (details) {
    form.set("category", details.category);
    form.set("description", details.description);
  }
  const response = await requestEvidence(`?kind=${kind}&passport=${passportId}`, address, { method: "POST", body: form });
  const saved: { hash: string; detailsHash?: string } = await response.json();
  if (saved.hash !== hash) throw new Error("The stored document did not match the selected file. Select it again and retry.");
  return saved;
}

export async function storeClaimEvidence(address: string, passportId: bigint, file: File, details: ClaimDetails) {
  const { hash, detailsHash } = await uploadPassportEvidence(address, "claim", passportId, file, details);
  if (!detailsHash || !isHexString(detailsHash, 32) || detailsHash === ZeroHash) {
    throw new Error("The private claim details could not be saved. Submit the claim again.");
  }
  return { evidenceHash: hash, detailsHash };
}

export async function storeRepairEvidence(address: string, passportId: bigint, file: File) {
  return (await uploadPassportEvidence(address, "repair", passportId, file)).hash;
}

export async function fetchClaimDetails(address: string, passportId: bigint, claimId: bigint): Promise<ClaimDetails> {
  const response = await requestEvidence(`?kind=claim&passport=${passportId}&claim=${claimId}&view=details`, address);
  return response.json();
}

export async function fetchEvidence(address: string, proof: EvidenceProof) {
  const reference = proof.reference;
  const search = new URLSearchParams({ kind: reference.kind, passport: reference.passportId.toString() });
  if (reference.kind === "claim") search.set("claim", reference.claimId.toString());
  if (reference.kind === "repair") search.set("record", reference.recordNumber.toString());
  const response = await requestEvidence(`?${search}`, address);
  const file = await response.blob();
  return new File([file], proof.label, { type: file.type });
}
