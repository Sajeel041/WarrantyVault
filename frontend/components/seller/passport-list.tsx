"use client";

import { Files, PackageOpen } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CoverageStatus, formatMockUsdc, type SellerPassport } from "@/lib/seller";

export type PassportAction =
  | { kind: "activate"; id: bigint; buyer: string }
  | { kind: "cancel" | "withdraw"; id: bigint };

const coverageLabels = ["Funded", "Active", "Exhausted", "Expired", "Cancelled"];
const gradeLabels = ["—", "A", "B", "C"];

function expiryLabel(expiry: bigint) {
  if (expiry === 0n) return "—";
  const date = new Date(Number(expiry * 1_000n));
  return Number.isNaN(date.getTime()) ? `${expiry} (Unix seconds)` : new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "short",
  }).format(date);
}

export function PassportList({ passports, seller, loading, busy, onAction, activity }: {
  passports: SellerPassport[] | null;
  seller: string | null;
  loading: boolean;
  busy: boolean;
  onAction: (action: PassportAction) => Promise<boolean>;
  activity: { id: bigint; notice: ReactNode } | null;
}) {
  return (
    <section className="seller-panel" aria-labelledby="passports-title">
      <div className="seller-panel-header">
        <span className="step-icon"><Files size={22} aria-hidden="true" /></span>
        <div><h2 id="passports-title">Registered passports</h2><p>Activate coverage and manage unused reserves.</p></div>
      </div>
      {loading && !passports ? <p className="seller-empty" role="status">Reading registered devices…</p> : null}
      {!loading && !passports && <p className="seller-empty">Connect a wallet on Hardhat Local to see its registrations.</p>}
      {passports?.length === 0 && (
        <div className="seller-empty"><PackageOpen size={24} aria-hidden="true" /><p>Your registered devices will appear here.</p></div>
      )}
      <div className="seller-passports">
        {passports?.map((passport) => {
          const { id, device, owner, status } = passport;
          const unsold = status === CoverageStatus.Funded && seller === owner;
          const canWithdraw = status === CoverageStatus.Expired && device.reserveRemaining > 0n && device.pendingClaimId === 0n;
          return (
            <article className="seller-passport" key={id.toString()} aria-label={`Passport #${id}`}>
              <div className="seller-passport-heading">
                <div><Link href={`/verify?passport=${id}`}>Passport #{id.toString()}</Link><h3>{device.model}</h3></div>
                <span className={`seller-badge${status === CoverageStatus.Active ? " seller-badge-positive" : ""}`}>
                  {coverageLabels[status] ?? "Unknown"}
                </span>
              </div>
              <dl className="seller-passport-details">
                <div><dt>Condition</dt><dd>Grade {gradeLabels[Number(device.grade)] ?? "—"}</dd></div>
                <div><dt>Remaining reserve</dt><dd>{formatMockUsdc(device.reserveRemaining)}</dd></div>
                <div><dt>Warranty expiry</dt><dd>{expiryLabel(device.expiresAt)}</dd></div>
              </dl>
              {device.pendingClaimId > 0n && <p className="seller-hint">Claim #{device.pendingClaimId.toString()} is pending.</p>}
              {unsold && (
                <div className="seller-device-actions">
                  <form onSubmit={(event) => {
                    event.preventDefault();
                    const buyer = String(new FormData(event.currentTarget).get("buyer") ?? "");
                    void onAction({ kind: "activate", id, buyer });
                  }}>
                    <label>Buyer wallet<input name="buyer" placeholder="0x…" required disabled={busy} /></label>
                    <button type="submit" className="button button-solid" disabled={busy}>Start warranty</button>
                  </form>
                  <details className="seller-cancel">
                    <summary>Cancel unsold registration</summary>
                    <p>The reserve returns to the seller and the device commitment stays archived.</p>
                    <button type="button" className="button seller-secondary" disabled={busy}
                      onClick={() => void onAction({ kind: "cancel", id })}>Confirm cancellation</button>
                  </details>
                </div>
              )}
              {canWithdraw && <button type="button" className="button seller-secondary seller-withdraw" disabled={busy}
                onClick={() => void onAction({ kind: "withdraw", id })}>Withdraw unused reserve</button>}
              {activity?.id === id && activity.notice}
            </article>
          );
        })}
      </div>
    </section>
  );
}
