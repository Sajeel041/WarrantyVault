import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { digest, mediaType } from "../lib/server/evidence-content.mjs";
import { getSupabaseEvidenceStore, missingSupabaseObject } from "../lib/server/evidence-supabase.mjs";

const maxBytes = 5 * 1024 * 1024;
const ownerName = /^[0-9a-f]{40}$/;
const hashName = /^[0-9a-f]{64}$/;

class MigrationError extends Error {}

async function checkedDirectory(path, label) {
  const entry = await lstat(path).catch(() => null);
  if (!entry?.isDirectory() || entry.isSymbolicLink()) {
    throw new MigrationError(`${label} must be an existing directory without a symbolic link.`);
  }
  return realpath(path);
}

function samePath(left, right) {
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

async function readEvidence(file, index) {
  const label = `Local evidence file ${index}`;
  const before = await lstat(file.path);
  if (!before.isFile() || before.isSymbolicLink() || !samePath(await realpath(file.path), file.path)) {
    throw new MigrationError(`${label} must be a regular file without a symbolic link.`);
  }
  if (before.size < 1 || before.size > maxBytes) {
    throw new MigrationError(`${label} must contain between 1 byte and 5 MiB.`);
  }

  const handle = await open(file.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) {
      throw new MigrationError(`${label} changed while being verified.`);
    }
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== before.size) throw new MigrationError(`${label} changed while being verified.`);
    const bytes = buffer.subarray(0, offset);
    const type = mediaType(bytes);
    if (digest(bytes) !== file.hash || !type) {
      throw new MigrationError(`${label} has a mismatched SHA-256 or unsupported content.`);
    }
    return { bytes, type };
  } finally {
    await handle.close();
  }
}

async function findEvidence(source) {
  const root = await checkedDirectory(resolve(source), "The private evidence source");
  const files = join(root, "files");
  if (!samePath(await checkedDirectory(files, "The files folder"), files)) {
    throw new MigrationError("The files folder must stay inside the private evidence source.");
  }

  const evidence = [];
  for (const owner of await readdir(files, { withFileTypes: true })) {
    if (!ownerName.test(owner.name) || !owner.isDirectory()) {
      throw new MigrationError("The files folder contains an invalid owner directory.");
    }
    const ownerPath = join(files, owner.name);
    if (!samePath(await checkedDirectory(ownerPath, "An evidence owner folder"), ownerPath)) {
      throw new MigrationError("Evidence owner directories must stay inside the files folder.");
    }
    for (const entry of await readdir(ownerPath, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith(".write-")) continue;
      if (!entry.isFile() || !hashName.test(entry.name)) {
        throw new MigrationError("An evidence owner folder contains an invalid file entry.");
      }
      const file = {
        path: join(ownerPath, entry.name),
        object: `files/${owner.name}/${entry.name}`,
        hash: `0x${entry.name}`,
      };
      await readEvidence(file, evidence.length + 1);
      evidence.push(file);
    }
  }
  return evidence;
}

async function matchingObject(store, file, bytes, index) {
  const response = await store.read(file.object);
  if (await missingSupabaseObject(response)) {
    await response.body?.cancel().catch(() => {});
    return false;
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new MigrationError(`Supabase could not read evidence object ${index}.`);
  }

  let offset = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length ||
          !Buffer.from(value).equals(bytes.subarray(offset, offset + value.length))) {
        await reader.cancel().catch(() => {});
        throw new MigrationError(`Supabase evidence object ${index} does not match the local SHA-256.`);
      }
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== bytes.length) {
    throw new MigrationError(`Supabase evidence object ${index} does not match the local SHA-256.`);
  }
  return true;
}

function evidenceStore() {
  try {
    loadEnvFile(fileURLToPath(new URL("../.env.local", import.meta.url)));
  } catch (error) {
    if (error?.code !== "ENOENT") throw new MigrationError("Unable to load frontend/.env.local.");
  }
  let store;
  try {
    store = getSupabaseEvidenceStore();
  } catch {
    throw new MigrationError("Check the Supabase project URL and storage credentials.");
  }
  if (!store) {
    throw new MigrationError("Set WARRANTYVAULT_SUPABASE_URL and WARRANTYVAULT_SUPABASE_SECRET_KEY before importing evidence.");
  }
  return store;
}

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const paths = args.filter((arg) => !arg.startsWith("--"));
  if (paths.length !== 1 || args.length !== (check ? 2 : 1)) {
    throw new MigrationError("Usage: node frontend/scripts/migrate-evidence-files.mjs <private-data-dir> [--check]");
  }

  const evidence = await findEvidence(paths[0]);
  if (check || !evidence.length) {
    console.log(`Verified ${evidence.length} local evidence file(s).`);
    return;
  }

  const store = evidenceStore();
  let uploaded = 0;
  let alreadyPresent = 0;
  for (const [position, file] of evidence.entries()) {
    const index = position + 1;
    const { bytes, type } = await readEvidence(file, index);
    if (await matchingObject(store, file, bytes, index)) {
      alreadyPresent++;
      continue;
    }

    // A request can lose its response after writing. Check the final object either way.
    const response = await store.write(file.object, bytes, type).catch(() => null);
    await response?.body?.cancel().catch(() => {});
    if (!(await matchingObject(store, file, bytes, index))) {
      throw new MigrationError(`Supabase upload for evidence object ${index} could not be verified.`);
    }
    if (response?.ok) uploaded++;
  }
  const confirmed = evidence.length - uploaded - alreadyPresent;
  console.log(`Verified ${evidence.length} evidence file(s). Uploaded ${uploaded}. Already present ${alreadyPresent}. Confirmed after an uncertain upload ${confirmed}.`);
}

main().catch((error) => {
  console.error(error instanceof MigrationError ? error.message : "The evidence migration could not finish. Check the source folder and Supabase connection.");
  process.exitCode = 1;
});
