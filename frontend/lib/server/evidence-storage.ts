import { createHash, createHmac, randomBytes } from "node:crypto";
import { link, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { maxEvidenceBytes } from "@/lib/evidence";
import { EvidenceError } from "@/lib/server/evidence-http";

const mediaTypes = {
  "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "text/plain": "txt",
} as const;
type MediaType = keyof typeof mediaTypes;
type EvidenceFile = { bytes: Buffer; type: MediaType; hash: string };

function fileError(error: unknown, code: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

function within(root: string, target: string) {
  const path = relative(root, target);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

export async function privateStorageDirectory() {
  const app = await realpath(process.cwd());
  const requestedPath = process.env.WARRANTYVAULT_DATA_DIR;
  if (requestedPath && !isAbsolute(requestedPath)) throw new Error("WARRANTYVAULT_DATA_DIR must be an absolute path.");
  // Evidence lives at runtime, outside the Next.js deployable file trace.
  const storage = resolve(/* turbopackIgnore: true */ requestedPath || join(app, ".warrantyvault-private"));
  const assets = ["public", ".next", "out"].map((folder) => join(/* turbopackIgnore: true */ app, folder));
  const roots = [...assets, ...await Promise.all(assets.map(async (folder) => {
    try { return await realpath(/* turbopackIgnore: true */ folder); }
    catch (error) { if (fileError(error, "ENOENT")) return folder; throw error; }
  }))];
  const isPrivate = (path: string) => roots.every((root) => !within(root, path) && !within(path, root));
  if (!isPrivate(storage)) throw new Error("Choose a private evidence directory outside public and build output.");
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const canonical = await realpath(/* turbopackIgnore: true */ storage);
  if (!isPrivate(canonical)) throw new Error("Choose a private evidence directory outside public and build output.");
  return canonical;
}

function digest(bytes: Buffer) {
  return `0x${createHash("sha256").update(bytes).digest("hex")}`;
}

function mediaType(bytes: Buffer): MediaType | null {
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

export async function validateEvidenceFile(input: FormDataEntryValue | null, textOnly = false): Promise<EvidenceFile> {
  if (!(input instanceof File) || input.size === 0) throw new EvidenceError(400, "Choose a nonempty document.");
  if (input.size > maxEvidenceBytes) throw new EvidenceError(413, "Each document must be 5 MiB or smaller.");
  const bytes = Buffer.from(await input.arrayBuffer());
  const type = mediaType(bytes);
  const declared = input.type.split(";")[0];
  if (!type || (textOnly && type !== "text/plain") || (declared && declared !== "application/octet-stream" && declared !== type)) {
    throw new EvidenceError(415, textOnly ? "Send the warranty terms as UTF-8 text." : "Choose a PDF, PNG, JPEG, WebP, or UTF-8 text document with matching content.");
  }
  return { bytes, type, hash: digest(bytes) };
}

async function publish(path: string, bytes: Buffer) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const draft = join(directory, `.write-${randomBytes(16).toString("hex")}`);
  try {
    await writeFile(draft, bytes, { flag: "wx", mode: 0o600 });
    await link(draft, path);
  } catch (error) {
    if (!fileError(error, "EEXIST")) throw error;
  } finally {
    await unlink(draft).catch((error: unknown) => { if (!fileError(error, "ENOENT")) throw error; });
  }
}

async function evidencePath(uploader: string, hash: string) {
  if (!/^0x[0-9a-f]{40}$/i.test(uploader) || !/^0x[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid evidence reference.");
  return join(await privateStorageDirectory(), "files", uploader.slice(2).toLowerCase(), hash.slice(2));
}

export async function saveEvidenceFile(uploader: string, file: EvidenceFile) {
  const path = await evidencePath(uploader, file.hash);
  await publish(path, file.bytes);
  if (digest(await readFile(path)) !== file.hash) throw new EvidenceError(409, "The stored copy failed its integrity check.");
  return file.hash;
}

export async function loadEvidenceFile(uploader: string, hash: string) {
  let bytes: Buffer;
  try {
    bytes = await readFile(await evidencePath(uploader, hash));
  } catch (error) {
    if (fileError(error, "ENOENT")) throw new EvidenceError(404, "A stored copy is unavailable. Verify a local copy if you have one.");
    throw error;
  }
  const type = mediaType(bytes);
  if (digest(bytes) !== hash || !type || bytes.byteLength > maxEvidenceBytes) {
    throw new EvidenceError(409, "The stored copy failed its integrity check.");
  }
  return { bytes, type, extension: mediaTypes[type] };
}

export async function deviceCommitment(input: unknown) {
  const raw = typeof input === "string" ? input.trim() : "";
  const imei = /^[0-9 -]{15,40}$/.test(raw) ? raw.replace(/[ -]/g, "") : "";
  if (!/^\d{15}$/.test(imei)) throw new EvidenceError(400, "Enter a 15-digit IMEI. Spaces and hyphens are allowed.");
  const path = join(await privateStorageDirectory(), "imei.key");
  let key: Buffer;
  try {
    key = await readFile(path);
  } catch (error) {
    if (!fileError(error, "ENOENT")) throw error;
    await publish(path, randomBytes(32));
    key = await readFile(path);
  }
  if (key.byteLength !== 32) throw new Error("The device commitment key could not be read.");
  return `0x${createHmac("sha256", key).update("warrantyvault:device-imei:v1\0").update(imei).digest("hex")}`;
}
