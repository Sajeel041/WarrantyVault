import { MaxUint256, ZeroAddress, ZeroHash, getAddress, isHexString, parseUnits, sha256, toUtf8Bytes } from "ethers";
import deployment from "@/contracts/31337.json";
import { getLocalContracts, withLocalProvider } from "@/lib/blockchain";

export const vaultAddress = deployment.contracts.WarrantyVault.address;
const maxDuration = (1n << 64n) - 1n;

function text(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function parseReserve(value: string) {
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) return null;
  try {
    const amount = parseUnits(value, 6);
    return amount > 0n && amount <= MaxUint256 ? amount : null;
  } catch {
    return null;
  }
}

export function parseWalletAddress(value: string, label: string) {
  let address: string;
  try { address = getAddress(value.trim()); }
  catch { throw new Error(`Enter a valid ${label} wallet address.`); }
  if (address === ZeroAddress) throw new Error(`Enter a valid ${label} wallet address.`);
  return address;
}

export async function prepareRegistration(form: FormData, seller: string, maxFee: bigint) {
  const model = text(form, "model").trim();
  const grade = Number(text(form, "grade"));
  if (!model || ![1, 2, 3].includes(grade)) throw new Error("Enter the device model and condition grade.");
  const imeiCommitment = text(form, "commitment").trim().toLowerCase();
  if (!isHexString(imeiCommitment, 32) || imeiCommitment === ZeroHash) throw new Error("Enter a nonzero 32-byte device commitment.");
  const reserve = parseReserve(text(form, "reserve"));
  if (reserve === null) throw new Error("Enter a positive repair reserve with up to six decimal places.");
  const days = text(form, "duration");
  const duration = /^\d+$/.test(days) ? BigInt(days) * 86_400n : 0n;
  if (duration === 0n || duration > maxDuration) throw new Error("Enter a supported warranty duration in whole days.");

  const primaryArbiter = parseWalletAddress(text(form, "primary"), "primary arbiter");
  const fallbackArbiter = parseWalletAddress(text(form, "fallback"), "fallback arbiter");
  if (primaryArbiter === fallbackArbiter || primaryArbiter === seller || fallbackArbiter === seller) {
    throw new Error("Choose two different arbiters who are separate from the seller wallet.");
  }
  const inspection = form.get("inspection");
  const terms = text(form, "terms");
  if (!(inspection instanceof File) || inspection.size === 0 || !terms.trim()) {
    throw new Error("Select an inspection document and enter the warranty terms.");
  }

  return {
    imeiCommitment, model, grade,
    inspectionHash: sha256(new Uint8Array(await inspection.arrayBuffer())),
    termsHash: sha256(toUtf8Bytes(terms)),
    warrantyDurationSeconds: duration,
    reserve, primaryArbiter, fallbackArbiter, maxFee,
  };
}

export async function checkRegistration(seller: string, registration: Awaited<ReturnType<typeof prepareRegistration>>) {
  return withLocalProvider(async (provider) => {
    const { vault, token } = getLocalContracts(provider);
    const [sellerApproved, primaryApproved, fallbackApproved, existingId, fee, balance, allowance] = await Promise.all([
      vault.approvedSellers(seller),
      vault.approvedArbiters(registration.primaryArbiter),
      vault.approvedArbiters(registration.fallbackArbiter),
      vault.tokenOfImei(registration.imeiCommitment),
      vault.fee(),
      token.balanceOf(seller),
      token.allowance(seller, vaultAddress),
    ]);
    if (!sellerApproved) throw new Error("This wallet needs seller approval before registering devices.");
    if (!primaryApproved || !fallbackApproved) throw new Error("An arbiter is no longer approved. Refresh the dashboard and select another.");
    if (existingId !== 0n) throw new Error(`That device commitment is already assigned to passport #${existingId}.`);
    if (fee > registration.maxFee) throw new Error("The registration fee increased. Refresh the quote and try again.");
    const cost: bigint = registration.reserve + fee;
    if (cost > MaxUint256 || balance < cost) throw new Error("Your MockUSDC balance is below the registration total.");
    return { cost, allowance: allowance as bigint };
  });
}
