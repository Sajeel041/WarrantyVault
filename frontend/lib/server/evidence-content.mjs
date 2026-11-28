import { createHash } from "node:crypto";

/** @param {Buffer} bytes */
export function digest(bytes) {
  return `0x${createHash("sha256").update(bytes).digest("hex")}`;
}

/**
 * @param {Buffer} bytes
 * @returns {"application/pdf" | "image/png" | "image/jpeg" | "image/webp" | "text/plain" | null}
 */
export function mediaType(bytes) {
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "image/png";
  if (bytes.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) return "text/plain";
  } catch { /* Unsupported binary format. */ }
  return null;
}
