import { createHmac, randomBytes } from "node:crypto";
import { link, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { maxEvidenceBytes } from "@/lib/evidence";
import { EvidenceError, limitedBody } from "@/lib/server/evidence-http";
import { digest, mediaType } from "./evidence-content.mjs";
import { getSupabaseEvidenceStore, missingSupabaseObject } from "./evidence-supabase.mjs";

const mediaTypes = {
  "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "text/plain": "txt",
} as const;
type MediaType = keyof typeof mediaTypes;
type EvidenceFile = { bytes: Buffer; type: MediaType; hash: string };
type SupabaseEvidenceStore = NonNullable<ReturnType<typeof getSupabaseEvidenceStore>>;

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

export async function validateEvidenceFile(input: FormDataEntryValue | null, textOnly = false): Promise<EvidenceFile> {
  if (!(input instanceof File) || input.size === 0) throw new EvidenceError(400, "Choose a nonempty document.");
  if (input.size > maxEvidenceBytes) throw new EvidenceError(413, "Each document must be 5 MiB or smaller.");
  const bytes = Buffer.from(await input.arrayBuffer());
  return validateEvidenceBytes(bytes, input.type, textOnly);
}

function validateEvidenceBytes(bytes: Buffer, contentType: string, textOnly: boolean): EvidenceFile {
  if (!bytes.length) throw new EvidenceError(400, "Choose a nonempty document.");
  const type = mediaType(bytes);
  const declared = contentType.split(";")[0];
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

export function evidenceObjectPath(uploader: string, hash: string) {
  if (!/^0x[0-9a-f]{40}$/i.test(uploader) || !/^0x[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid evidence reference.");
  return `files/${uploader.slice(2).toLowerCase()}/${hash.slice(2)}`;
}

async function evidencePath(uploader: string, hash: string) {
  return join(await privateStorageDirectory(), evidenceObjectPath(uploader, hash));
}

export async function readSupabaseEvidence(store: SupabaseEvidenceStore, path: string) {
  const response = await store.read(path);
  if (await missingSupabaseObject(response)) return null;
  if (!response.ok) throw new Error("Supabase could not read the stored evidence.");
  const bytes = Buffer.from(await limitedBody(response, maxEvidenceBytes));
  return { bytes, type: response.headers.get("content-type") ?? "" };
}

export async function finishSupabaseEvidence(
  store: SupabaseEvidenceStore, uploader: string, stagedPath: string, expectedHash: string, textOnly = false,
) {
  const destination = evidenceObjectPath(uploader, expectedHash);
  const staged = await readSupabaseEvidence(store, stagedPath);
  const source = staged ?? await readSupabaseEvidence(store, destination);
  if (!source) throw new EvidenceError(404, "The uploaded document is unavailable. Select it again and retry.");
  const file = validateEvidenceBytes(source.bytes, source.type, textOnly);
  if (file.hash !== expectedHash) throw new EvidenceError(409, "The uploaded document did not match the selected file.");
  if (!staged) return file.hash;

  // The final key is immutable. If a parallel upload won, verify the existing copy.
  const stored = await store.write(destination, file.bytes, file.type);
  await stored.body?.cancel().catch(() => undefined);
  if (!stored.ok) {
    const existing = await readSupabaseEvidence(store, destination);
    if (!existing) throw new Error("Supabase could not store the evidence.");
    if (digest(existing.bytes) !== file.hash) throw new EvidenceError(409, "The stored copy failed its integrity check.");
  }
  return file.hash;
}

export async function signedEvidenceDownload(store: SupabaseEvidenceStore, uploader: string, hash: string) {
  const path = evidenceObjectPath(uploader, hash);
  const file = await readSupabaseEvidence(store, path);
  if (!file) throw new EvidenceError(404, "A stored copy is unavailable. Verify a local copy if you have one.");
  const type = mediaType(file.bytes);
  if (digest(file.bytes) !== hash || !type) throw new EvidenceError(409, "The stored copy failed its integrity check.");
  return { downloadUrl: await store.downloadUrl(path), type };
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
  const configured = process.env.WARRANTYVAULT_IMEI_KEY?.trim();
  if (configured) {
    if (!/^[0-9a-f]{64}$/i.test(configured)) throw new Error("The device commitment key must be 32 bytes encoded in hex.");
    return commitImei(Buffer.from(configured, "hex"), imei);
  }
  if (getSupabaseEvidenceStore()) throw new EvidenceError(503, "Device identifier registration requires a hosted commitment key.");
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
  return commitImei(key, imei);
}

function commitImei(key: Buffer, imei: string) {
  return `0x${createHmac("sha256", key).update("warrantyvault:device-imei:v1\0").update(imei).digest("hex")}`;
}
