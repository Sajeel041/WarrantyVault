"use client";

import { formatUnits, sha256, toUtf8Bytes } from "ethers";
import Link from "next/link";
import type { FormEvent } from "react";
import { DocumentReview } from "@/components/document-review";
import { CoverageBadges, PassportFacts, PassportHistories, RecordBadge } from "@/components/passport-record";
import { WalletWorkspace, WorkspaceTransaction } from "@/components/wallet-workspace";
import { decisionRestriction, readArbiterDashboard, repairRestriction, type ArbiterRecord } from "@/lib/arbiter";
import { getLocalContracts, localChain } from "@/lib/blockchain";
import { formatBlockDate, formatMockUsdc } from "@/lib/passport";
import { useWalletWorkspace, type WorkspaceActivity } from "@/lib/use-wallet-workspace";
import { formText, hashLocalFile, parseMockUsdc } from "@/lib/vault-inputs";

type ReviewAction = "approve" | "reject" | "repair";

export function ArbiterDashboard() {
  const workspace = useWalletWorkspace(readArbiterDashboard);
  const { wallet, address, data, loading, busy, error, activity } = workspace;

  async function act(kind: ReviewAction, record: ArbiterRecord, form: FormData) {
    if (!address || !data) return false;
    const { passport, pending } = record;
    const title = kind === "repair" ? `Record repair for passport #${passport.id}` :
      `${kind === "approve" ? "Approve" : "Reject"} claim #${pending?.id}`;
    return workspace.perform(title, async () => {
      const overrides = { chainId: localChain.id };
      if (kind === "repair") {
        const restriction = repairRestriction(passport, address);
        if (restriction) throw new Error(restriction);
        const file = form.get("repair");
        if (!(file instanceof File) || file.size === 0) throw new Error("Select a completed repair document.");
        const recordHash = await hashLocalFile(file);
        return (signer) => getLocalContracts(signer).vault.addServiceRecord(passport.id, recordHash, overrides);
      }

      if (!pending) throw new Error("This passport has no pending claim.");
      const restriction = decisionRestriction(passport, pending, address, data.timestamp, data.fallbackDelay);
      if (restriction) throw new Error(restriction);
      const notes = formText(form, "decision");
      if (!notes.trim()) throw new Error(kind === "reject" ? "Enter the rejection reason." : "Enter your decision notes.");
      const decisionHash = sha256(toUtf8Bytes(notes));
      if (kind === "reject") return (signer) => getLocalContracts(signer).vault.rejectClaim(pending.id, decisionHash, overrides);
      const payout = parseMockUsdc(formText(form, "payout"));
      if (payout === null || payout === 0n || payout > pending.requestedAmount || payout > passport.device.reserveRemaining) {
        throw new Error("Enter a positive payout within the requested amount and remaining reserve.");
      }
      return (signer) => getLocalContracts(signer).vault.approveClaim(pending.id, payout, decisionHash, overrides);
    }, passport.id.toString());
  }

  const records = data ? [...data.records].sort((left, right) => Number(Boolean(right.pending)) - Number(Boolean(left.pending))) : [];
  return (
    <WalletWorkspace title="Arbiter dashboard" description="Review assigned claims, record decisions, and add repair records."
      walletLabel="Arbiter wallet" wallet={wallet} address={address} loadError={error} loading={loading} busy={busy} onRefresh={workspace.refresh}
      badge={data ? <RecordBadge tone={data.approved ? "positive" : "neutral"}>{data.approved ? "Approved arbiter" : "New assignments disabled"}</RecordBadge> : undefined}>
      {!address && <p className="record-panel record-hint">Connect your arbiter wallet on Hardhat Local to see its assignments.</p>}
      {loading && !data && <p className="record-panel record-hint" role="status">Reading assigned passports…</p>}
      {data && (records.length === 0 ? <p className="record-panel record-hint">This wallet has no assigned passports.</p> : (
        <div className="record-panel workspace-summary" aria-label="Arbiter assignments">
          <strong>{records.filter(({ pending }) => pending !== null).length} pending claims</strong>
          <p className="record-hint">{records.length} assigned passports</p>
        </div>
      ))}
      <div className="workspace-stack" key={address}>
        {address && data && records.map((record) => {
          const id = record.passport.id.toString();
          return <ArbiterPassport key={id} record={record} address={address} timestamp={data.timestamp}
            fallbackDelay={data.fallbackDelay} disabled={busy || loading} onAction={act}
            activity={activity?.target === id ? activity : null} />;
        })}
      </div>
    </WalletWorkspace>
  );
}

function ArbiterPassport({ record, address, timestamp, fallbackDelay, disabled, onAction, activity }: {
  record: ArbiterRecord;
  address: string;
  timestamp: bigint;
  fallbackDelay: bigint;
  disabled: boolean;
  onAction: (kind: ReviewAction, record: ArbiterRecord, form: FormData) => Promise<boolean>;
  activity: WorkspaceActivity | null;
}) {
  const { passport, pending, claims, history } = record;
  const { id, device } = passport;
  const claimBlock = pending ? decisionRestriction(passport, pending, address, timestamp, fallbackDelay) : null;
  const repairBlock = repairRestriction(passport, address);
  const payoutLimit = pending && pending.requestedAmount < device.reserveRemaining ? pending.requestedAmount : device.reserveRemaining;

  async function submit(event: FormEvent<HTMLFormElement>, kind: ReviewAction) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await onAction(kind, record, new FormData(form))) form.reset();
  }

  return (
    <article className="record-panel" aria-label={`Passport #${id}`}>
      <div className="record-heading">
        <div><Link className="workspace-link" href={`/verify?passport=${id}`}>Passport #{id.toString()}</Link><h2>{device.model}</h2></div>
        <CoverageBadges passport={passport} />
      </div>
      <p className="record-hint">{device.primaryArbiter === address ? "Primary arbiter assignment" : "Fallback arbiter assignment"}</p>
      <PassportFacts passport={passport} />
      {pending && (
        <section className="workspace-action" aria-label={`Claim #${pending.id} review`}>
          <h3>Pending claim #{pending.id.toString()}</h3>
          <dl className="record-amounts">
            <div><dt>Requested compensation</dt><dd>{formatMockUsdc(pending.requestedAmount)}</dd></div>
            <div><dt>Filed</dt><dd>{formatBlockDate(pending.filedAt)}</dd></div>
            <div><dt>Claimant</dt><dd><code>{pending.claimant}</code></dd></div>
          </dl>
          {pending.claimant !== address && <DocumentReview key={pending.id.toString()} proofs={[
            { id: "evidence", label: "Claim evidence", hash: pending.evidenceHash },
            { id: "terms", label: "Warranty terms", hash: device.termsHash },
            { id: "inspection", label: "Inspection document", hash: device.inspectionHash },
          ]} />}
          {claimBlock ? <p className="record-hint workspace-block">{claimBlock}</p> : (
            <>
              <p className="record-hint workspace-block">The browser hashes the decision notes or rejection reason for the on-chain record.</p>
              <div className="workspace-action-grid">
                <form className="workspace-form" aria-label="Approve claim" onSubmit={(event) => void submit(event, "approve")}>
                  <fieldset disabled={disabled}>
                    <label>Payout (mUSDC)<input name="payout" inputMode="decimal" defaultValue={formatUnits(payoutLimit, 6)} required /></label>
                    <label>Decision notes<textarea name="decision" rows={3} required /></label>
                    <button type="submit" className="button button-solid">Approve claim</button>
                  </fieldset>
                </form>
                <form className="workspace-form" aria-label="Reject claim" onSubmit={(event) => void submit(event, "reject")}>
                  <fieldset disabled={disabled}>
                    <label>Rejection reason<textarea name="decision" rows={3} required /></label>
                    <button type="submit" className="button record-button">Reject claim</button>
                  </fieldset>
                </form>
              </div>
            </>
          )}
        </section>
      )}
      {repairBlock ? <p className="record-hint workspace-block">{repairBlock}</p> : (
        <details className="workspace-history">
          <summary>Add completed repair record</summary>
          <form className="workspace-form workspace-block" onSubmit={(event) => void submit(event, "repair")}>
            <fieldset disabled={disabled}>
              <label>Repair document<input name="repair" type="file" required /></label>
              <p className="record-hint">Hash the repair document to append it to this passport's public repair history.</p>
              <button type="submit" className="button record-button">Record repair</button>
            </fieldset>
          </form>
        </details>
      )}
      <WorkspaceTransaction activity={activity} />
      <details className="workspace-history">
        <summary>Claim and repair history</summary>
        <PassportHistories claims={claims} history={history} />
      </details>
    </article>
  );
}
