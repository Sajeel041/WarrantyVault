export function getSupabaseEvidenceStore() {
  const project = process.env.WARRANTYVAULT_SUPABASE_URL?.trim();
  const key = process.env.WARRANTYVAULT_SUPABASE_SECRET_KEY?.trim();
  if (!project && !key) return null;
  if (!project || !key) throw new Error("Configure both Supabase evidence storage variables.");
  const bucket = process.env.WARRANTYVAULT_SUPABASE_BUCKET?.trim() || "warrantyvault-evidence";
  if (!/^[a-z0-9_-]{1,100}$/.test(bucket)) throw new Error("Use a valid private evidence bucket name.");

  const url = new URL(project);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))) {
    throw new Error("Use the Supabase project origin for evidence storage.");
  }
  const storage = `${url.origin}/storage/v1`;
  const headers = { apikey: key, ...(!key.startsWith("sb_secret_") && { Authorization: `Bearer ${key}` }) };

  /**
   * @param {string} path
   * @param {RequestInit} [options]
   */
  function request(path, options = {}) {
    return fetch(storage + path, {
      ...options, headers: { ...headers, ...options.headers }, cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(15000),
    });
  }

  /** @param {string} method @param {object} value */
  function json(method, value) {
    return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) };
  }

  /** @param {string} prefix @param {string} path @param {string} key @param {object} options */
  async function signedUrl(prefix, path, key, options) {
    const endpoint = `/object/${prefix}/${bucket}/${path}`;
    const response = await request(endpoint, json("POST", options));
    if (!response.ok) throw new Error("Supabase could not sign an evidence link.");
    const signedPath = (await response.json())[key];
    if (typeof signedPath !== "string") throw new Error("Supabase returned an invalid evidence link.");
    const signed = new URL(signedPath.startsWith("/object/") ? storage + signedPath : signedPath, storage + "/");
    if (signed.origin !== url.origin || signed.pathname !== "/storage/v1" + endpoint || !signed.searchParams.get("token")) {
      throw new Error("Supabase returned an unexpected evidence link.");
    }
    return signed.href;
  }

  return {
    /** @param {string} path */
    uploadUrl: (path) => signedUrl("upload/sign", path, "url", {}),
    /** @param {string} path */
    downloadUrl: (path) => signedUrl("sign", path, "signedURL", { expiresIn: 60 }),
    /** @param {string} path */
    read: (path) => request(`/object/authenticated/${bucket}/${path}`),
    /** @param {string} path @param {Uint8Array} bytes @param {string} type */
    write: (path, bytes, type) => request(`/object/${bucket}/${path}`, {
      method: "POST", headers: { "Content-Type": type, "x-upsert": "false", "Cache-Control": "no-store" },
      body: new Uint8Array(bytes),
    }),
    /** @param {string[]} paths */
    remove: (paths) => request(`/object/${bucket}`, json("DELETE", { prefixes: paths })),
  };
}

/** @param {Response} response */
export async function missingSupabaseObject(response) {
  if (response.status === 404) return true;
  if (response.status !== 400) return false;
  const error = await response.json().catch(() => null);
  return String(error?.statusCode) === "404" || error?.error === "not_found" || error?.error === "NoSuchKey";
}
