import { createHash } from "node:crypto";

/**
 * @param {string} scope
 * @param {string} category
 * @param {string} description
 * @param {string} salt
 */
export function claimDetailsHash(scope, category, description, salt) {
  const payload = JSON.stringify(["warrantyvault:claim-details:v1", scope, category, description, salt]);
  return `0x${createHash("sha256").update(payload).digest("hex")}`;
}

/** @param {string} category @param {string} description */
export function claimDetailsContentHash(category, description) {
  const payload = JSON.stringify([category, description]);
  return createHash("sha256").update(payload).digest("hex");
}
