import { MaxUint256, ZeroAddress, getAddress, parseUnits, sha256 } from "ethers";

export function formText(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function parseMockUsdc(value: string) {
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) return null;
  try {
    const amount = parseUnits(value, 6);
    return amount <= MaxUint256 ? amount : null;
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

export async function hashLocalFile(file: File) {
  return sha256(new Uint8Array(await file.arrayBuffer()));
}
