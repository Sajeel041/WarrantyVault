"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { walletErrorMessage } from "@/lib/blockchain";
import type { EvidenceProof } from "@/lib/evidence";
import { fetchEvidence } from "@/lib/evidence-client";
import { hashLocalFile } from "@/lib/vault-inputs";

type Review = { error: string } | { file: File; excerpt: string | null; saved: boolean };
const previewTypes = new Map([
  ["application/pdf", "pdf"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["text/plain", "txt"],
]);
const excerptBytes = 16 * 1024;

export function DocumentReview({ address, proofs }: { address: string; proofs: readonly EvidenceProof[] }) {
  const proofId = useId();
  const [review, setReview] = useState<Review | null>(null);
  const [selection, setSelection] = useState(proofs[0].id);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const file = review && "file" in review ? review.file : null;
  const proof = proofs.find(({ id }) => id === selection) ?? proofs[0];

  useEffect(() => {
    if (!file || !previewTypes.has(file.type)) return;
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function inspect(read: () => Promise<File>, saved: boolean) {
    setReview(null);
    setBusy(true);
    try {
      const document = await read();
      if (await hashLocalFile(document) !== proof.hash) {
        setReview({ error: "The selected file's SHA-256 hash differs from the on-chain hash." });
        return;
      }
      const showText = document.type.startsWith("text/") || /\.txt$/i.test(document.name);
      const excerpt = showText ? await document.slice(0, excerptBytes).text() : null;
      setReview({ file: document, excerpt, saved });
    } catch (error) {
      setReview({ error: walletErrorMessage(error, "Could not open the document. Choose it again and retry.") });
    } finally {
      setBusy(false);
    }
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const document = new FormData(event.currentTarget).get("document");
    if (!(document instanceof File) || document.size === 0) {
      setReview({ error: "Select a supporting document to verify." });
    } else {
      void inspect(async () => document, false);
    }
  }

  return (
    <details className="workspace-history document-review">
      <summary>Review supporting documents</summary>
      <p className="record-hint">Open a stored document with your wallet or verify a local copy. The browser compares its SHA-256 hash with the on-chain record.</p>
      <dl className="document-proof-list"><div><dt>{proof.label} hash</dt><dd><code>{proof.hash}</code></dd></div></dl>
      <form method="post" className="workspace-form" onChange={() => setReview(null)} onSubmit={verify}>
        <fieldset disabled={busy}>
          <div className="workspace-field">
            <label htmlFor={proofId}>Document type</label>
            <select id={proofId} name="proof" value={proof.id} onChange={(event) => setSelection(event.target.value)}>
              {proofs.map((proof) => <option key={proof.id} value={proof.id}>{proof.label}</option>)}
            </select>
          </div>
          <label>Local document<input name="document" type="file" required /></label>
          <div className="document-buttons">
            <button type="button" className="button button-solid" onClick={() => void inspect(() => fetchEvidence(address, proof), true)}>Open stored document</button>
            <button type="submit" className="button record-button">Verify local copy</button>
          </div>
        </fieldset>
      </form>
      {busy && <p className="record-hint" role="status">Checking document integrity…</p>}
      {review && ("error" in review ? <p className="workspace-alert" role="alert">{review.error}</p> : (
        <div className="document-preview">
          <p role="status"><strong>{review.file.name}</strong> matches the on-chain hash.</p>
          {review.excerpt !== null && <pre>{review.excerpt}</pre>}
          {review.excerpt !== null && review.file.size > excerptBytes && <p className="record-hint">Showing the first 16 KiB.</p>}
          {preview?.file === review.file && <div className="document-buttons">
            {review.excerpt === null && <a className="workspace-link" href={preview.url} target="_blank" rel="noopener noreferrer">Open matching document</a>}
            {review.saved && <a className="workspace-link" href={preview.url} download={`${proof.reference.kind}.${previewTypes.get(review.file.type)}`}>Download verified copy</a>}
          </div>}
        </div>
      ))}
    </details>
  );
}
