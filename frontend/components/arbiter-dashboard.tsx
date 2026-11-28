"use client";

import { sha256, toUtf8Bytes } from "ethers";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { DocumentReview } from "@/components/document-review";
import { LoadingStatus } from "@/components/loading-status";
import { CoverageBadges, PassportFacts, PassportHistories, RecordBadge } from "@/components/passport-record";
import { WalletWorkspace, WorkspaceTransaction } from "@/components/wallet-workspace";
import { decisionRestriction, readArbiterDashboard, repairRestriction, type ArbiterRecord } from "@/lib/arbiter";
import { diagnosisClaimsEnabled, getContracts, vaultChain } from "@/lib/blockchain";
import { faultCategories, type ClaimDetails } from "@/lib/claim-details";
import { evidenceFileAccept, evidenceProofs } from "@/lib/evidence";
import { fetchClaimDetails, storeRepairEvidence } from "@/lib/evidence-client";
import { formatBlockDate, formatMockUsdc } from "@/lib/passport";
import { useWalletWorkspace, type WorkspaceActivity } from "@/lib/use-wallet-workspace";
import { formText, parseMockUsdc } from "@/lib/vault-inputs";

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
      const overrides = { chainId: vaultChain.id };
      if (kind === "repair") {
        const restriction = repairRestriction(passport, address);
        if (restriction) throw new Error(restriction);
        const file = form.get("repair");
        if (!(file instanceof File) || file.size === 0) throw new Error("Select a completed repair document.");
        const recordHash = await storeRepairEvidence(address, passport.id, file);
        return (signer) => getContracts(signer).vault.addServiceRecord(passport.id, recordHash, overrides);
      }

      if (!pending) throw new Error("This passport has no pending claim.");
      if (!diagnosisClaimsEnabled) throw new Error("Claim decisions require the diagnosis-enabled vault in this app.");
      const restriction = decisionRestriction(passport, pending, address, data.timestamp, data.fallbackDelay);
      if (restriction) throw new Error(restriction);
      const notes = formText(form, "decision");
      if (!notes.trim()) throw new Error(kind === "reject" ? "Enter the rejection reason." : "Enter your decision notes.");
      const decisionHash = sha256(toUtf8Bytes(notes));
      if (kind === "reject") return (signer) => getContracts(signer).vault.rejectClaim(pending.id, decisionHash, overrides);
      const eligibleCost = parseMockUsdc(formText(form, "eligibleCost"));
      if (eligibleCost === null || eligibleCost === 0n) {
        throw new Error("Enter a positive eligible repair cost, up to six decimal places.");
      }
      return (signer) => getContracts(signer).vault.approveDiagnosedClaim(pending.id, eligibleCost, decisionHash, overrides);
    }, passport.id.toString());
  }

  const records = data ? [...data.records].sort((left, right) => Number(Boolean(right.pending)) - Number(Boolean(left.pending))) : [];
  return (
    <WalletWorkspace title="Arbiter dashboard" description="Review assigned claims, record decisions, and add repair records."
      walletLabel="Arbiter wallet" wallet={wallet} address={address} loadError={error} loading={loading} busy={busy} onRefresh={workspace.refresh}
      badge={data ? <RecordBadge tone={data.approved ? "positive" : "neutral"}>{data.approved ? "Approved arbiter" : "New assignments disabled"}</RecordBadge> : undefined}>
      {!address && <p className="record-panel record-hint">Connect your arbiter wallet on {vaultChain.name} to see its assignments.</p>}
      {loading && !data && <LoadingStatus className="record-panel record-hint">Reading assigned passports…</LoadingStatus>}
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
  const claimBlock = pending && (diagnosisClaimsEnabled
    ? decisionRestriction(passport, pending, address, timestamp, fallbackDelay)
    : "Claim decisions require the diagnosis-enabled vault in this app.");
  const repairBlock = repairRestriction(passport, address);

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
      <DocumentReview address={address} proofs={evidenceProofs(passport, claims, history)} />
      {pending && (
        <section className="workspace-action" aria-label={`Claim #${pending.id} review`}>
          <h3>Pending claim #{pending.id.toString()}</h3>
          <dl className="record-amounts">
            <div><dt>Filed</dt><dd>{formatBlockDate(pending.filedAt)}</dd></div>
            <div><dt>Claimant</dt><dd><code>{pending.claimant}</code></dd></div>
          </dl>
          {pending.detailsHash && <PrivateClaimDetails key={pending.id.toString()} address={address} passportId={id}
            claimId={pending.id} disabled={disabled} />}
          {claimBlock ? <p className="record-hint workspace-block">{claimBlock}</p> : (
            <>
              <p className="record-hint workspace-block">The browser hashes the decision notes or rejection reason for the on-chain record.</p>
              <div className="workspace-action-grid">
                <ApproveClaimForm key={pending.id.toString()} reserve={device.reserveRemaining} disabled={disabled}
                  onSubmit={(event) => void submit(event, "approve")} />
                <form method="post" className="workspace-form" aria-label="Reject claim" onSubmit={(event) => void submit(event, "reject")}>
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
          <form method="post" className="workspace-form workspace-block" onSubmit={(event) => void submit(event, "repair")}>
            <fieldset disabled={disabled}>
              <label>Repair document<input name="repair" type="file" accept={evidenceFileAccept} required /></label>
              <p className="record-hint">The app saves the repair document privately and appends its hash to the passport history.</p>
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

function PrivateClaimDetails({ address, passportId, claimId, disabled }: {
  address: string; passportId: bigint; claimId: bigint; disabled: boolean;
}) {
  const [details, setDetails] = useState<ClaimDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function review() {
    setLoading(true);
    setError(null);
    try {
      setDetails(await fetchClaimDetails(address, passportId, claimId));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not open the claim details.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="workspace-block">
      {details ? <dl className="record-amounts">
        <div><dt>Fault category</dt><dd>{faultCategories[details.category]}</dd></div>
        <div><dt>Problem description</dt><dd className="claim-description">{details.description}</dd></div>
      </dl> : <button type="button" className="button record-button" disabled={disabled || loading} onClick={() => void review()}>
        {loading ? "Opening claim details…" : "Review claim details"}
      </button>}
      {error && <p className="record-hint" role="alert">{error}</p>}
    </div>
  );
}

function ApproveClaimForm({ reserve, disabled, onSubmit }: {
  reserve: bigint; disabled: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [cost, setCost] = useState("");
  const eligibleCost = parseMockUsdc(cost);
  const payout = eligibleCost === null ? null : eligibleCost < reserve ? eligibleCost : reserve;
  return (
    <form method="post" className="workspace-form" aria-label="Approve claim" onSubmit={onSubmit}>
      <fieldset disabled={disabled}>
        <label>Eligible repair cost (mUSDC)<input name="eligibleCost" inputMode="decimal" placeholder="12.00" required
          value={cost} onChange={(event) => setCost(event.target.value)} /></label>
        <p className="record-hint" aria-live="polite">Estimated payout {payout === null ? "—" : formatMockUsdc(payout)}</p>
        <label>Decision notes<textarea name="decision" rows={3} required /></label>
        <button type="submit" className="button button-solid">Approve claim</button>
      </fieldset>
    </form>
  );
}
