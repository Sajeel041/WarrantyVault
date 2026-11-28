"use client";

import { formatUnits } from "ethers";
import type { FormEvent } from "react";
import { LoadingStatus } from "@/components/loading-status";
import { RecordBadge } from "@/components/passport-record";
import { WalletWorkspace, WorkspaceTransaction } from "@/components/wallet-workspace";
import { getContracts, vaultChain } from "@/lib/blockchain";
import { readAdminDashboard } from "@/lib/admin";
import { formatMockUsdc } from "@/lib/passport";
import type { ApprovalRole, RoleApproval } from "@/lib/role-approvals";
import { useWalletWorkspace, type WorkspaceActivity } from "@/lib/use-wallet-workspace";
import { formText, parseMockUsdc, parseWalletAddress } from "@/lib/vault-inputs";

export function AdminDashboard() {
  const workspace = useWalletWorkspace(readAdminDashboard);
  const { wallet, address, data, loading, busy, error, activity } = workspace;
  const disabled = busy || loading || !data?.authorized;

  function updateRole(role: ApprovalRole, form: FormData) {
    if (!data?.authorized) return Promise.resolve(false);
    const enabled = formText(form, "approval") === "approve";
    return workspace.perform(`${enabled ? "Approve" : "Disable"} ${role}`, () => {
      const account = parseWalletAddress(formText(form, "account"), role);
      return (signer) => {
        const { vault } = getContracts(signer);
        const overrides = { chainId: vaultChain.id };
        return role === "seller" ? vault.setSeller(account, enabled, overrides) : vault.setArbiter(account, enabled, overrides);
      };
    }, role);
  }

  function updateFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const form = new FormData(event.currentTarget);
    void workspace.perform("Update registration fee", () => {
      const amount = parseMockUsdc(formText(form, "fee"));
      if (amount === null) throw new Error("Enter a supported fee of zero or more, with up to six decimal places.");
      return (signer) => getContracts(signer).vault.setFee(amount, { chainId: vaultChain.id });
    }, "fee");
  }

  return (
    <WalletWorkspace title="Admin dashboard" description="Manage seller and arbiter approvals and review platform activity."
      walletLabel="Admin wallet" wallet={wallet} address={address} loadError={error} loading={loading} busy={busy} onRefresh={workspace.refresh}
      badge={data ? <RecordBadge tone={data.authorized ? "positive" : "attention"}>{data.authorized ? "Contract owner" : "Administrator wallet required"}</RecordBadge> : undefined}>
      {!address && <p className="record-panel record-hint">Connect your admin wallet on {vaultChain.name} to view platform settings.</p>}
      {loading && !data && <LoadingStatus className="record-panel record-hint">Reading platform settings…</LoadingStatus>}
      {data && <>
        {!data.authorized && <p className="record-panel record-hint">Connect the contract owner to change approvals and fees.</p>}
        <dl className="workspace-stats" aria-label="Platform statistics">
          <div className="record-panel"><dt>Registered passports</dt><dd>{data.registrations}</dd></div>
          <div className="record-panel"><dt>Claims filed</dt><dd>{data.claims}</dd></div>
          <div className="record-panel"><dt>Reserves locked</dt><dd>{formatMockUsdc(data.totalReserved)}</dd></div>
          <div className="record-panel"><dt>Treasury balance</dt><dd>{formatMockUsdc(data.treasuryBalance)}</dd></div>
        </dl>
        <div className="workspace-action-grid" key={address}>
          <RoleSettings role="seller" approvals={data.sellers} disabled={disabled} onUpdate={updateRole}
            activity={activity?.target === "seller" ? activity : null} />
          <RoleSettings role="arbiter" approvals={data.arbiters} disabled={disabled} onUpdate={updateRole}
            activity={activity?.target === "arbiter" ? activity : null} />
        </div>
        <section className="record-panel" aria-label="Registration fee settings">
          <div className="record-section-heading"><h2>Registration fee</h2><RecordBadge>{formatMockUsdc(data.fee)}</RecordBadge></div>
          <dl className="record-wallets">
            <div><dt>Fee recipient</dt><dd><code>{data.feeRecipient}</code></dd></div>
            <div><dt>Contract owner</dt><dd><code>{data.owner}</code></dd></div>
          </dl>
          <form key={`${address}:${data.fee}`} className="workspace-form" onSubmit={updateFee}>
            <fieldset disabled={disabled}>
              <label>New fee (mUSDC)<input name="fee" className="workspace-amount-input" inputMode="decimal" defaultValue={formatUnits(data.fee, 6)} required /></label>
              <p className="record-hint">The fee applies to future registrations. Each passport's repair reserve is tracked separately.</p>
              <button type="submit" className="button button-solid">Update fee</button>
            </fieldset>
          </form>
          <WorkspaceTransaction activity={activity?.target === "fee" ? activity : null} />
          <p className="record-hint workspace-block">{vaultChain.name} · Block {data.blockNumber}</p>
        </section>
      </>}
    </WalletWorkspace>
  );
}

function RoleSettings({ role, approvals, disabled, onUpdate, activity }: {
  role: ApprovalRole;
  approvals: readonly RoleApproval[];
  disabled: boolean;
  onUpdate: (role: ApprovalRole, form: FormData) => Promise<boolean>;
  activity: WorkspaceActivity | null;
}) {
  const title = role === "seller" ? "Seller approvals" : "Arbiter approvals";
  const count = approvals.filter(({ enabled }) => enabled).length;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await onUpdate(role, new FormData(form))) form.reset();
  }

  return (
    <section className="record-panel" aria-label={title}>
      <div className="record-section-heading"><h2>{title}</h2><RecordBadge>{count} approved</RecordBadge></div>
      <p className="record-hint workspace-block">{role === "seller" ? "Set access to new device registrations." : "Set access to future warranty assignments."}</p>
      <form className="workspace-form" onSubmit={(event) => void submit(event)}>
        <fieldset disabled={disabled}>
          <label>Wallet address<input name="account" placeholder="0x…" autoComplete="off" required /></label>
          <div className="workspace-field">
            <label htmlFor={`${role}-approval-action`}>Approval action</label>
            <select id={`${role}-approval-action`} name="approval" defaultValue="approve">
              <option value="approve">Approve</option><option value="disable">Disable</option>
            </select>
          </div>
          <button type="submit" className="button button-solid">Save {role} approval</button>
        </fieldset>
      </form>
      <WorkspaceTransaction activity={activity} />
      {approvals.length > 0 && <ul className="workspace-approval-list">
        {approvals.map(({ address, enabled }) => <li key={address}><code>{address}</code>
          <RecordBadge tone={enabled ? "positive" : "neutral"}>{enabled ? "Approved" : "Disabled"}</RecordBadge></li>)}
      </ul>}
    </section>
  );
}
