"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import { DocumentReview } from "@/components/document-review";
import { LoadingStatus } from "@/components/loading-status";
import { CoverageBadges, PassportFacts, PassportHistories } from "@/components/passport-record";
import { WalletWorkspace, WorkspaceTransaction } from "@/components/wallet-workspace";
import { getContracts, vaultChain } from "@/lib/blockchain";
import { faultCategories, isFaultCategory, maxClaimDescriptionLength } from "@/lib/claim-details";
import { evidenceFileAccept, evidenceProofs } from "@/lib/evidence";
import { storeClaimEvidence } from "@/lib/evidence-client";
import { claimRestriction, readOwnerDashboard, remainingWarrantyDays, transferRestriction, type OwnedPassport } from "@/lib/owner";
import type { Passport } from "@/lib/passport";
import { formText, parseWalletAddress } from "@/lib/vault-inputs";
import { useWalletWorkspace, type WorkspaceActivity } from "@/lib/use-wallet-workspace";

type OwnerAction = "claim" | "transfer";

export function OwnerDashboard() {
  const workspace = useWalletWorkspace(readOwnerDashboard);
  const { wallet, address, data, loading, busy, error, activity } = workspace;

  async function act(kind: OwnerAction, passport: Passport, form: FormData) {
    if (!address || address !== passport.owner) return false;
    const id = passport.id.toString();
    const title = kind === "claim" ? `File claim for passport #${id}` : `Transfer passport #${id}`;
    return workspace.perform(title, async () => {
      const overrides = { chainId: vaultChain.id };
      if (kind === "claim") {
        const restriction = claimRestriction(passport);
        if (restriction) throw new Error(restriction);
        const category = formText(form, "category");
        if (!isFaultCategory(category)) throw new Error("Choose a fault category.");
        const description = formText(form, "description").trim();
        if (!description || description.length > maxClaimDescriptionLength) throw new Error("Enter a fault description of up to 2,000 characters.");
        const evidence = form.get("evidence");
        if (!(evidence instanceof File) || evidence.size === 0) throw new Error("Select a claim evidence document.");
        const { evidenceHash, detailsHash } = await storeClaimEvidence(address, passport.id, evidence, { category, description });
        return (signer) => getContracts(signer).vault.fileClaim(passport.id, evidenceHash, detailsHash, overrides);
      }
      const restriction = transferRestriction(passport);
      if (restriction) throw new Error(restriction);
      const recipient = parseWalletAddress(formText(form, "recipient"), "recipient");
      if (recipient === address) throw new Error("Enter a recipient address different from your wallet.");
      return (signer) => getContracts(signer).vault["safeTransferFrom(address,address,uint256)"](address, recipient, passport.id, overrides);
    }, id);
  }

  const activityHasPassport = data?.records.some(({ passport }) => passport.id.toString() === activity?.target);
  return (
    <WalletWorkspace title="Owner dashboard" description="Manage your passports, repair coverage, and claims."
      walletLabel="Buyer wallet" accountLabel="Connected wallet"
      wallet={wallet} address={address} loadError={error} loading={loading} busy={busy} onRefresh={workspace.refresh}>
      {!activityHasPassport && <WorkspaceTransaction activity={activity} />}
      {!address && <p className="record-panel record-hint">Connect your buyer wallet on {vaultChain.name} to view its passports.</p>}
      {loading && !data && <LoadingStatus className="record-panel record-hint">Reading owned passports…</LoadingStatus>}
      {data?.records.length === 0 && <p className="record-panel record-hint">This wallet holds no device passports.</p>}
      <div className="workspace-stack" key={address}>
        {data?.records.map((record) => {
          const id = record.passport.id.toString();
          return <OwnerPassport key={id} record={record} timestamp={data.timestamp} disabled={busy || loading}
            activity={activity?.target === id ? activity : null} onAction={act} />;
        })}
      </div>
    </WalletWorkspace>
  );
}

function OwnerPassport({ record, timestamp, disabled, activity, onAction }: {
  record: OwnedPassport;
  timestamp: bigint;
  disabled: boolean;
  activity: WorkspaceActivity | null;
  onAction: (kind: OwnerAction, passport: Passport, form: FormData) => Promise<boolean>;
}) {
  const { passport, claims, history } = record;
  const id = passport.id.toString();
  const claimBlock = claimRestriction(passport);
  const transferBlock = transferRestriction(passport);

  async function submit(event: FormEvent<HTMLFormElement>, kind: OwnerAction) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await onAction(kind, passport, new FormData(form))) form.reset();
  }

  return (
    <article className="record-panel" aria-label={`Passport #${id}`}>
      <div className="record-heading">
        <div><Link className="workspace-link" href={`/verify?passport=${id}`}>Passport #{id}</Link><h2>{passport.device.model}</h2></div>
        <CoverageBadges passport={passport} />
      </div>
      <PassportFacts passport={passport} remainingTime={remainingWarrantyDays(passport, timestamp)} />
      <div className="workspace-action-grid">
        <section className="workspace-action" aria-label="File a repair claim">
          <h3>File a repair claim</h3>
          {claimBlock ? <p className="record-hint">{claimBlock}</p> : (
            <form method="post" className="workspace-form" onSubmit={(event) => void submit(event, "claim")}>
              <fieldset disabled={disabled}>
                <div className="workspace-field">
                  <label htmlFor={`fault-category-${id}`}>Fault category</label>
                  <select id={`fault-category-${id}`} name="category" defaultValue="" required>
                    <option value="" disabled>Choose a category</option>
                    {Object.entries(faultCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                <label>Problem description<textarea name="description" rows={3} maxLength={maxClaimDescriptionLength} required /></label>
                <label>Claim evidence<input name="evidence" type="file" accept={evidenceFileAccept} required /></label>
                <p className="record-hint">Your assigned arbiter will review the fault and evidence. Filing locks transfers until the claim is resolved.</p>
                <button type="submit" className="button button-solid">Submit claim</button>
              </fieldset>
            </form>
          )}
        </section>
        <section className="workspace-action" aria-label="Transfer passport">
          <h3>Transfer passport</h3>
          {transferBlock ? <p className="record-hint">{transferBlock}</p> : (
            <form className="workspace-form" onSubmit={(event) => void submit(event, "transfer")}>
              <fieldset disabled={disabled}>
                <label>Recipient wallet<input name="recipient" placeholder="0x…" autoComplete="off" required /></label>
                <p className="record-hint">The recipient inherits the existing warranty dates and remaining reserve.</p>
                <button type="submit" className="button record-button">Transfer passport</button>
              </fieldset>
            </form>
          )}
        </section>
      </div>
      <WorkspaceTransaction activity={activity} />
      <DocumentReview address={passport.owner} proofs={evidenceProofs(passport, claims.filter((claim) => claim.claimant === passport.owner), history)} />
      <details className="workspace-history">
        <summary>Claim and repair history</summary>
        <PassportHistories claims={claims} history={history} />
      </details>
    </article>
  );
}
