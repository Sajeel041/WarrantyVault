import { MaxUint256, ZeroHash, isHexString, sha256, toUtf8Bytes } from "ethers";
import deployment from "@/contracts/31337.json";
import { getLocalContracts, withLocalProvider } from "@/lib/blockchain";
import { maxEvidenceBytes } from "@/lib/evidence";
import { requestDeviceCommitment } from "@/lib/evidence-client";
import { formText, hashLocalFile, parseMockUsdc, parseWalletAddress } from "@/lib/vault-inputs";

export const vaultAddress = deployment.contracts.WarrantyVault.address;
const maxDuration = (1n << 64n) - 1n;

export function parseReserve(value: string) {
  const amount = parseMockUsdc(value);
  return amount === 0n ? null : amount;
}

export async function prepareRegistration(form: FormData, seller: string, maxFee: bigint) {
  const model = formText(form, "model").trim();
  const grade = Number(formText(form, "grade"));
  if (!model || ![1, 2, 3].includes(grade)) throw new Error("Enter the device model and condition grade.");
  const reserve = parseReserve(formText(form, "reserve"));
  if (reserve === null) throw new Error("Enter a positive repair reserve with up to six decimal places.");
  const days = formText(form, "duration");
  const duration = /^\d+$/.test(days) ? BigInt(days) * 86_400n : 0n;
  if (duration === 0n || duration > maxDuration) throw new Error("Enter a supported warranty duration in whole days.");

  const primaryArbiter = parseWalletAddress(formText(form, "primary"), "primary arbiter");
  const fallbackArbiter = parseWalletAddress(formText(form, "fallback"), "fallback arbiter");
  if (primaryArbiter === fallbackArbiter || primaryArbiter === seller || fallbackArbiter === seller) {
    throw new Error("Choose two different arbiters who are separate from the seller wallet.");
  }
  const inspection = form.get("inspection");
  const terms = formText(form, "terms");
  if (!(inspection instanceof File) || inspection.size === 0 || !terms.trim()) {
    throw new Error("Select an inspection document and enter the warranty terms.");
  }
  const termsBytes = toUtf8Bytes(terms);
  if (inspection.size > maxEvidenceBytes || termsBytes.byteLength > maxEvidenceBytes) throw new Error("Each document must be 5 MiB or smaller.");
  const imeiCommitment = form.has("imei") ? await requestDeviceCommitment(seller, formText(form, "imei"))
    : formText(form, "commitment").trim().toLowerCase();
  if (!isHexString(imeiCommitment, 32) || imeiCommitment === ZeroHash) throw new Error("Enter a nonzero 32-byte device commitment.");

  return {
    inspection, terms,
    registration: {
      imeiCommitment, model, grade, inspectionHash: await hashLocalFile(inspection), termsHash: sha256(termsBytes),
      warrantyDurationSeconds: duration, reserve, primaryArbiter, fallbackArbiter, maxFee,
    },
  };
}

export async function checkRegistration(seller: string, registration: Awaited<ReturnType<typeof prepareRegistration>>["registration"]) {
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
