"use client";

import { formatUnits } from "ethers";
import { CircleAlert, CircleCheck, LoaderCircle, Network, Wallet, X } from "lucide-react";
import { useRef } from "react";
import { LoadingStatus } from "@/components/loading-status";
import { getContracts, vaultChain } from "@/lib/blockchain";
import type { TransactionState } from "@/lib/use-local-transaction";
import { useWallet } from "@/components/wallet-provider";

export function TransactionNotice({ state }: { state: TransactionState }) {
  if (state.phase === "idle") return null;
  const labels = {
    signature: "Confirm in your wallet",
    pending: "Waiting for confirmation",
    confirmed: "Transaction confirmed",
    failed: "Transaction needs attention",
  };
  const hash = "hash" in state ? state.hash : undefined;
  const waiting = state.phase === "signature" || state.phase === "pending";
  const StatusIcon = state.phase === "failed" ? CircleAlert : state.phase === "confirmed" ? CircleCheck : LoaderCircle;
  return (
    <div className={`wallet-transaction${state.phase === "failed" ? " wallet-error" : ""}`}
      role={state.phase === "failed" ? "alert" : "status"}>
      <div className="transaction-status">
        <StatusIcon size={18} className={waiting ? "status-spinner" : undefined} aria-hidden="true" />
        <strong>{labels[state.phase]}</strong>
      </div>
      {state.phase === "signature" && <p className="transaction-context">Open your wallet to review the request.</p>}
      {state.phase === "pending" && <p className="transaction-context">You can check progress in your wallet.</p>}
      {state.phase === "failed" && <p>{state.message}</p>}
      {state.phase === "confirmed" && <p>Block {state.blockNumber}</p>}
      {hash && <code className="wallet-hash">{hash}</code>}
      {!waiting && hash && vaultChain.explorerUrl && (
        <a className="chain-explorer-link" href={`${vaultChain.explorerUrl}/tx/${hash}`} target="_blank" rel="noopener noreferrer">
          View on Fuji Explorer
        </a>
      )}
    </div>
  );
}

export function WalletMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const wallet = useWallet();
  const { address, chainId } = wallet.session;
  const onRequiredNetwork = Boolean(address && chainId === vaultChain.id);
  const shortAddress = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : null;
  const formattedBalance = wallet.chain.status === "ready" && wallet.balance !== null
    ? `${formatUnits(wallet.balance, wallet.chain.data.decimals)} ${wallet.chain.data.symbol}`
    : "—";

  return (
    <>
      <button className="button button-outline wallet-button" type="button"
        aria-label={address ? "Wallet details" : "Connect wallet"}
        onClick={() => { dialog.current?.showModal(); wallet.refresh(); }}>
        <Wallet size={17} aria-hidden="true" />
        <span className="wallet-label">{shortAddress ?? "Connect wallet"}</span>
      </button>
      <dialog ref={dialog} className="wallet-dialog" aria-labelledby="wallet-title">
        <div className="dialog-header">
          <Wallet size={24} aria-hidden="true" />
          <form method="dialog">
            <button className="icon-button" type="submit" aria-label="Close wallet dialog"><X size={20} aria-hidden="true" /></button>
          </form>
        </div>
        <h2 id="wallet-title">{address ? "Your wallet" : "Connect wallet"}</h2>
        <section className="wallet-card" aria-label="WarrantyVault network">
          <div className="wallet-card-heading">
            <span><Network size={17} aria-hidden="true" /> {vaultChain.name} · {vaultChain.id.toString()}</span>
            <button className="wallet-refresh" type="button" onClick={wallet.refresh} disabled={wallet.chain.status === "loading"}>Refresh</button>
          </div>
          {wallet.chain.status === "loading" && <LoadingStatus>Reading balances and reserves…</LoadingStatus>}
          {wallet.chain.status === "error" && <p role="alert">{wallet.chain.message}</p>}
          {wallet.chain.status === "ready" && (
            <dl className="wallet-readings">
              <div><dt>Registration fee</dt><dd>{formatUnits(wallet.chain.data.fee, wallet.chain.data.decimals)} {wallet.chain.data.symbol}</dd></div>
              <div><dt>Funded reserves</dt><dd>{formatUnits(wallet.chain.data.totalReserved, wallet.chain.data.decimals)} {wallet.chain.data.symbol}</dd></div>
            </dl>
          )}
        </section>
        {address ? (
          <section className="wallet-card" aria-label="Connected account">
            <dl className="wallet-readings">
              <div className="wallet-address-row"><dt>Connected address</dt><dd><code className="wallet-hash">{address}</code></dd></div>
              <div><dt>Wallet network</dt><dd>{onRequiredNetwork ? vaultChain.name : `Chain ${chainId?.toString() ?? "unknown"}`}</dd></div>
              <div><dt>MockUSDC balance</dt><dd aria-live="polite">{formattedBalance}</dd></div>
            </dl>
            {onRequiredNetwork ? (
              <button className="button button-solid wallet-action" type="button"
                disabled={wallet.chain.status !== "ready" || wallet.transactionBusy}
                onClick={() => void wallet.runTransaction((signer) => getContracts(signer).token.faucet())}>
                Mint 1,000 mUSDC
              </button>
            ) : (
              <button className="button button-solid wallet-action" type="button" disabled={wallet.walletBusy}
                onClick={() => void wallet.updateWallet("switch")}>
                {wallet.walletBusy ? "Check your wallet…" : `Switch to ${vaultChain.name}`}
              </button>
            )}
          </section>
        ) : (
          <div className="wallet-connection-action">
            {wallet.available === false && <p>Open WarrantyVault in a browser with MetaMask or another compatible wallet to connect.</p>}
            <button className="button button-solid" type="button" disabled={!wallet.available || wallet.walletBusy}
              onClick={() => void wallet.updateWallet("connect")}>
              {wallet.walletBusy ? "Check your wallet…" : "Connect browser wallet"}
            </button>
          </div>
        )}
        {wallet.walletError && <p className="wallet-error" role="alert">{wallet.walletError}</p>}
        <TransactionNotice state={wallet.transaction} />
      </dialog>
    </>
  );
}
