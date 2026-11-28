"use client";

import { Coins, LoaderCircle, RefreshCw, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { RecordBadge } from "@/components/passport-record";
import { TransactionNotice } from "@/components/wallet-menu";
import type { useWallet } from "@/components/wallet-provider";
import { deploymentError, vaultChain } from "@/lib/blockchain";
import { formatMockUsdc } from "@/lib/passport";
import type { WorkspaceActivity } from "@/lib/use-wallet-workspace";

type WalletWorkspaceProps = {
  title: string;
  description: string;
  walletLabel: string;
  accountLabel?: string;
  wallet: ReturnType<typeof useWallet>;
  address: string | null;
  loadError: string | null;
  loading: boolean;
  busy: boolean;
  onRefresh: () => void;
  badge?: ReactNode;
  children: ReactNode;
};

export function WalletWorkspace({ title, description, walletLabel, accountLabel = walletLabel, wallet, address, loadError, loading, busy, onRefresh, badge, children }: WalletWorkspaceProps) {
  const account = wallet.session.address;
  const error = deploymentError ?? wallet.walletError ?? loadError;
  return (
    <main id="main-content" className="frame wallet-workspace flex-1">
      <div className="workspace-heading">
        <div><h1>{title}</h1><p>{description}</p></div>
        <button type="button" className="button record-button" disabled={!address || loading || busy} onClick={onRefresh}>
          <RefreshCw className={loading ? "status-spinner" : undefined} size={16} aria-hidden="true" /> Refresh
        </button>
      </div>
      <section className="record-panel workspace-wallet" aria-label={accountLabel}>
        <div className="workspace-wallet-identity">
          <span className="step-icon"><Wallet size={22} aria-hidden="true" /></span>
          <div><p className="record-caption">{accountLabel}</p><p>{account ?? "Connect a browser wallet"}</p></div>
        </div>
        <div><p className="record-caption">MockUSDC balance</p><strong>{wallet.balance === null ? "—" : formatMockUsdc(wallet.balance)}</strong></div>
        <div><p className="record-caption">Required network</p><strong>{vaultChain.name} · {vaultChain.id.toString()}</strong></div>
        {badge ?? <RecordBadge tone={address ? "positive" : "neutral"}>
          {address ? "Wallet connected" : account ? `Switch to ${vaultChain.name}` : "Wallet disconnected"}
        </RecordBadge>}
        {!account && <button type="button" className="button button-solid" disabled={!wallet.available || wallet.walletBusy}
          onClick={() => void wallet.updateWallet("connect")}>
          {wallet.walletBusy && <LoaderCircle className="status-spinner" size={16} aria-hidden="true" />}
          {wallet.walletBusy ? "Check your wallet…" : `Connect ${walletLabel.toLowerCase()}`}
        </button>}
        {account && !address && <button type="button" className="button button-solid" disabled={wallet.walletBusy}
          onClick={() => void wallet.updateWallet("switch")}>
          {wallet.walletBusy && <LoaderCircle className="status-spinner" size={16} aria-hidden="true" />}
          {wallet.walletBusy ? "Check your wallet…" : "Switch network"}
        </button>}
      </section>
      {wallet.available === false && <p className="record-hint">Open WarrantyVault in a browser with MetaMask or another compatible wallet to sign transactions.</p>}
      {error && <p className="workspace-alert" role="alert">{error}</p>}
      {children}
    </main>
  );
}

export function WorkspaceTransaction({ activity }: { activity: WorkspaceActivity | null }) {
  if (!activity) return null;
  return (
    <section className="workspace-activity" aria-label="Transaction status">
      <div><Coins size={17} aria-hidden="true" /><strong>{activity.title}</strong></div>
      {"error" in activity ? <p className="workspace-alert" role="alert">{activity.error}</p> : <TransactionNotice state={activity.transaction} />}
    </section>
  );
}
