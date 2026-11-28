"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { formText, hashLocalFile } from "@/lib/vault-inputs";

type Proof = { id: string; label: string; hash: string };
type Review = { error: string } | { file: File; excerpt: string | null };
const previewTypes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const excerptBytes = 16 * 1024;

export function DocumentReview({ proofs }: { proofs: readonly Proof[] }) {
  const proofId = useId();
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const file = review && "file" in review ? review.file : null;

  useEffect(() => {
    if (!file || !previewTypes.has(file.type)) return;
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const proof = proofs.find(({ id }) => id === formText(form, "proof"));
    const document = form.get("document");
    setReview(null);
    if (!proof || !(document instanceof File) || document.size === 0) {
      setReview({ error: "Select a supporting document to verify." });
      return;
    }
    setBusy(true);
    try {
      if (await hashLocalFile(document) !== proof.hash) {
        setReview({ error: "The selected file's SHA-256 hash differs from the on-chain hash." });
        return;
      }
      const showText = document.type.startsWith("text/") || /\.txt$/i.test(document.name);
      const excerpt = showText ? await document.slice(0, excerptBytes).text() : null;
      setReview({ file: document, excerpt });
    } catch {
      setReview({ error: "Could not read the selected document. Choose the file again and retry." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="workspace-history document-review">
      <summary>Review supporting documents</summary>
      <p className="record-hint">Choose a copy provided by the buyer or seller to check it against its on-chain hash. The browser reads the copy locally.</p>
      <dl className="document-proof-list">
        {proofs.map((proof) => <div key={proof.id}><dt>{proof.label} hash</dt><dd><code>{proof.hash}</code></dd></div>)}
      </dl>
      <form className="workspace-form" onChange={() => setReview(null)} onSubmit={(event) => void verify(event)}>
        <fieldset disabled={busy}>
          <div className="workspace-field">
            <label htmlFor={proofId}>Document type</label>
            <select id={proofId} name="proof">{proofs.map((proof) => <option key={proof.id} value={proof.id}>{proof.label}</option>)}</select>
          </div>
          <label>Local document<input name="document" type="file" required /></label>
          <button type="submit" className="button record-button">{busy ? "Checking hash…" : "Verify document"}</button>
        </fieldset>
      </form>
      {review && ("error" in review ? <p className="workspace-alert" role="alert">{review.error}</p> : (
        <div className="document-preview">
          <p role="status"><strong>{review.file.name}</strong> matches the on-chain hash.</p>
          {review.excerpt !== null && <pre>{review.excerpt}</pre>}
          {review.excerpt !== null && review.file.size > excerptBytes && <p className="record-hint">Showing the first 16 KiB.</p>}
          {preview?.file === review.file && <a className="workspace-link" href={preview.url} target="_blank" rel="noopener noreferrer">Open matching document</a>}
        </div>
      ))}
    </details>
  );
}
