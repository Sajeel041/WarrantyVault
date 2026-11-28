"use client";

import { ExternalLink, Info, RefreshCw } from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { useEffect, useState } from "react";
import { LoadingStatus } from "@/components/loading-status";
import { CoverageBadges, PassportFacts, PassportHistories } from "@/components/passport-record";
import { vaultChain, walletErrorMessage } from "@/lib/blockchain";
import { readPublicPassport } from "@/lib/passport";

type LookupState =
  | { status: "loading" }
  | { status: "ready"; record: Awaited<ReturnType<typeof readPublicPassport>> }
  | { status: "error"; message: string };

export function PublicPassport({ id }: { id: string }) {
  const [lookup, setLookup] = useState<LookupState>({ status: "loading" });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    void readPublicPassport(BigInt(id)).then((record) => {
      if (current) setLookup({ status: "ready", record });
    }, (error: unknown) => {
      if (current) setLookup({ status: "error", message: walletErrorMessage(error, `Could not read WarrantyVault from ${vaultChain.name}. Try again.`) });
    });
    return () => { current = false; };
  }, [id, revision]);

  function refresh() {
    setLookup({ status: "loading" });
    setRevision((current) => current + 1);
  }

  if (lookup.status === "loading") return (
    <div className="record-panel verification-loading">
      <LoadingStatus>Reading passport #{id} from {vaultChain.name}…</LoadingStatus>
    </div>
  );
  if (lookup.status === "error") return (
    <section className="record-panel">
      <p className="record-error" role="alert">{lookup.message}</p>
      <button type="button" className="button record-button" onClick={refresh}>Retry lookup</button>
    </section>
  );
  if (!lookup.record) return <p className="record-panel" role="status">Passport #{id} was not found on {vaultChain.name}. Check the ID supplied by the seller.</p>;

  const { passport, claims, history, blockNumber } = lookup.record;
  const url = new URL(`/verify?passport=${id}`, window.location.origin).href;
  return (
    <article className="verification-result" aria-label={`Passport #${id}`}>
      <div className="verification-record-grid">
        <section className="record-panel verification-device">
          <div className="record-heading verified-device-heading">
            <div><p className="record-caption">Passport #{id}</p><h2>{passport.device.model}</h2></div>
            <CoverageBadges passport={passport} />
          </div>
          <div className="verified-device-details">
            <PassportFacts passport={passport} />
            <div className="record-meta">
              <p className="record-hint">{vaultChain.name} · {vaultChain.explorerUrl ? (
                <a className="chain-explorer-link" href={`${vaultChain.explorerUrl}/block/${blockNumber}`} target="_blank" rel="noopener noreferrer"
                  aria-label={`View block ${blockNumber} on Fuji Explorer`}>
                  Block {blockNumber} <ExternalLink size={12} aria-hidden="true" />
                </a>
              ) : `Block ${blockNumber}`}</p>
              <button type="button" className="button record-button" onClick={refresh}><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
            </div>
          </div>
        </section>
        <PassportQr url={url} id={id} />
      </div>
      <section className="verification-limits" aria-label="Coverage limits">
        <Info size={20} aria-hidden="true" />
        <div><h3>Coverage limits</h3><p>Claims cover eligible repairs up to the remaining reserve. An assigned arbiter decides each claim. MockUSDC is a test token with no cash redemption.</p></div>
      </section>
      <PassportHistories claims={claims} history={history} />
    </article>
  );
}

function PassportQr({ url, id }: { url: string; id: string }) {
  const [copyStatus, setCopyStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("Verification link copied.");
    } catch {
      setCopyStatus("Select the verification link to copy it manually.");
    }
  }

  return (
    <aside className="record-panel verification-share" aria-label="Share this passport">
      <h3>Share this passport</h3>
      <div className="verification-qr-frame">
        <QRCodeCanvas value={url} size={168} fgColor="#10281c" level="M" marginSize={4} role="img" aria-label={`QR code for passport #${id}`} />
      </div>
      <code>{url}</code>
      <button type="button" className="button record-button" onClick={() => void copy()}>Copy verification link</button>
      {copyStatus && <p role="status" className="record-hint">{copyStatus}</p>}
    </aside>
  );
}
