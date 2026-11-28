"use client";

import { CircleCheck, Coins, LoaderCircle, RefreshCw, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWallet, type WalletWrite } from "@/components/wallet-provider";
import { TransactionNotice } from "@/components/wallet-menu";
import { deploymentError, getContracts, vaultChain, walletErrorMessage } from "@/lib/blockchain";
import { storeRegistrationEvidence } from "@/lib/evidence-client";
import { formatMockUsdc } from "@/lib/passport";
import { readSellerDashboard, type SellerDashboardData } from "@/lib/seller";
import { checkRegistration, prepareRegistration } from "@/lib/seller-registration";
import { parseWalletAddress } from "@/lib/vault-inputs";
import { sendVaultTransaction } from "@/lib/vault-transaction";
import type { TransactionState } from "@/lib/use-local-transaction";
import { PassportList, type PassportAction } from "@/components/seller/passport-list";
import { RegistrationForm } from "@/components/seller/registration-form";

type SellerRead = { address: string; key: string } & ({ data: SellerDashboardData } | { error: string });
type SellerActivity = { address: string; title: string; passportId?: bigint } & ({ transaction: TransactionState } | { error: string });
type SubmitSellerWrite = (title: string, send: WalletWrite) => Promise<boolean>;

export function SellerDashboard() {
  const wallet = useWallet();
  const { address, chainId } = wallet.session;
  const localAddress = chainId === vaultChain.id ? address : null;
  const [read, setRead] = useState<SellerRead | null>(null);
  const [revision, setRevision] = useState(0);
  const [activity, setActivity] = useState<SellerActivity | null>(null);
  const [working, setWorking] = useState(false);
  const actionLock = useRef(false);
  const receiptHash = wallet.transaction.phase === "confirmed" ? wallet.transaction.hash : "";
  const readKey = `${revision}:${receiptHash}`;
  const snapshot = localAddress && read?.address === localAddress ? read : null;
  const data = snapshot && "data" in snapshot ? snapshot.data : null;
  const loading = Boolean(localAddress && snapshot?.key !== readKey);
  const fee = data?.fee ?? (wallet.chain.status === "ready" ? wallet.chain.data.fee : null);
  const enabled = Boolean(localAddress && data && !loading);
  const busy = working || wallet.transactionBusy;
  const sellerActivity = activity?.address === localAddress ? activity : null;

  useEffect(() => {
    if (!localAddress) return;
    const address = localAddress;
    let current = true;
    void readSellerDashboard(address).then((data) => {
      if (current) setRead({ address, key: readKey, data });
    }, (error: unknown) => {
      if (current) setRead({ address, key: readKey, error: walletErrorMessage(error, `Could not read the seller dashboard from ${vaultChain.name}.`) });
    });
    return () => { current = false; };
  }, [localAddress, readKey]);

  async function perform(title: string, job: (submit: SubmitSellerWrite) => Promise<boolean>, passportId?: bigint) {
    if (!localAddress || !enabled || actionLock.current || wallet.transactionBusy) return false;
    actionLock.current = true;
    setWorking(true);
    const target = { address: localAddress, passportId };
    setActivity({ ...target, title, transaction: { phase: "idle" } });
    const submit: SubmitSellerWrite = (title, send) => wallet.runTransaction(send, (transaction) => {
      setActivity({ ...target, title, transaction });
    });
    try {
      return await job(submit);
    } catch (error) {
      setActivity({ ...target, title, error: walletErrorMessage(error, "The seller action could not be prepared.") });
      return false;
    } finally {
      actionLock.current = false;
      setWorking(false);
      setRevision((current) => current + 1);
    }
  }

  async function register(form: FormData) {
    if (!localAddress || !data?.approved) return false;
    const seller = localAddress;
    return perform("Preparing registration", async (submit) => {
      const { registration, inspection, terms } = await prepareRegistration(form, seller, data.fee);
      const { cost, allowance, vaultAddress } = await checkRegistration(seller, registration);
      await storeRegistrationEvidence(seller, inspection, terms, registration);
      if (allowance < cost) {
        const approved = await submit("Approve reserve and fee", (signer) => sendVaultTransaction(() =>
          getContracts(signer).token.approve(vaultAddress, cost, { chainId: vaultChain.id })));
        if (!approved) return false;
      }
      return submit("Register device", (signer) => sendVaultTransaction(() =>
        getContracts(signer).vault.registerDevice(registration, { chainId: vaultChain.id })));
    });
  }

  async function manage(passport: PassportAction) {
    const title = { activate: "Start warranty", cancel: "Cancel registration", withdraw: "Withdraw reserve" }[passport.kind];
    const actionTitle = `${title} for passport #${passport.id}`;
    return perform(actionTitle, async (submit) => {
      const buyer = passport.kind === "activate" ? parseWalletAddress(passport.buyer, "buyer") : null;
      if (buyer && buyer === localAddress) throw new Error("Enter a buyer address different from the seller wallet.");
      return submit(actionTitle, (signer) => sendVaultTransaction(() => {
        const { vault } = getContracts(signer);
        const overrides = { chainId: vaultChain.id };
        if (passport.kind === "activate") return vault.startWarranty(passport.id, buyer, overrides);
        if (passport.kind === "cancel") return vault.cancelRegistration(passport.id, overrides);
        return vault.withdrawReserve(passport.id, overrides);
      }));
    }, passport.id);
  }

  const status = data ? (data.approved ? "Approved seller" : "Seller approval required")
    : localAddress ? (loading ? "Reading seller status…" : "Seller status unavailable")
    : address ? `Switch to ${vaultChain.name}` : "Wallet disconnected";
  const error = deploymentError ?? wallet.walletError ?? (snapshot && "error" in snapshot ? snapshot.error : null);
  const stats = data?.stats;
  const notice = sellerActivity && (
    <section className="seller-activity" aria-label="Seller transaction status">
      <div><Coins size={18} aria-hidden="true" /><strong>{sellerActivity.title}</strong></div>
      {"error" in sellerActivity
        ? <p className="seller-error" role="alert">{sellerActivity.error}</p>
        : <TransactionNotice state={sellerActivity.transaction} />}
    </section>
  );
  const activityPassportId = sellerActivity?.passportId;
  return (
    <main id="main-content" className="frame seller-dashboard flex-1">
      <div className="seller-heading">
        <div><h1>Seller dashboard</h1><p>Register devices, fund coverage, and manage your warranty passports.</p></div>
        <button type="button" className="button seller-secondary" disabled={!localAddress || busy || loading}
          onClick={() => { setRevision((current) => current + 1); wallet.refresh(); }}>
          <RefreshCw className={loading ? "status-spinner" : undefined} size={16} aria-hidden="true" /> Refresh
        </button>
      </div>
      <section className="seller-account" aria-label="Seller wallet">
        <div className="seller-account-identity">
          <span className="step-icon"><Wallet size={22} aria-hidden="true" /></span>
          <div><p className="seller-caption">Seller wallet</p><p className="seller-address">{address ?? "Connect a browser wallet"}</p></div>
        </div>
        <div className="seller-account-meta"><p className="seller-caption">MockUSDC balance</p>
          <strong>{data ? formatMockUsdc(data.balance) : "—"}</strong></div>
        <div className="seller-account-meta"><p className="seller-caption">Required network</p><strong>{vaultChain.name} · {vaultChain.id.toString()}</strong></div>
        <span className={`seller-badge${data?.approved ? " seller-badge-positive" : ""}`}>
          {data?.approved && <CircleCheck size={15} aria-hidden="true" />}{status}
        </span>
        {!address && <button type="button" className="button button-solid" disabled={!wallet.available || wallet.walletBusy}
          onClick={() => void wallet.updateWallet("connect")}>
          {wallet.walletBusy && <LoaderCircle className="status-spinner" size={16} aria-hidden="true" />}
          {wallet.walletBusy ? "Check your wallet…" : "Connect seller wallet"}
        </button>}
        {address && !localAddress && <button type="button" className="button button-solid" disabled={wallet.walletBusy}
          onClick={() => void wallet.updateWallet("switch")}>
          {wallet.walletBusy && <LoaderCircle className="status-spinner" size={16} aria-hidden="true" />}
          {wallet.walletBusy ? "Check your wallet…" : "Switch network"}
        </button>}
      </section>
      {wallet.available === false && <p className="seller-hint seller-message">Open WarrantyVault in a browser with MetaMask or another compatible wallet to sign seller transactions.</p>}
      {error && <p className="seller-error" role="alert">{error}</p>}

      <dl className="seller-stats" aria-label="Seller statistics">
        <div><dt>Registered passports</dt><dd>{stats?.registeredCount.toString() ?? "—"}
          {stats && <small>{stats.activatedCount.toString()} activated · {stats.cancelledCount.toString()} cancelled</small>}</dd></div>
        <div><dt>Reserves funded</dt><dd>{stats ? formatMockUsdc(stats.reserveFunded) : "—"}</dd></div>
        <div><dt>Reserves locked</dt><dd>{stats ? formatMockUsdc(stats.reserveLocked) : "—"}</dd></div>
        <div><dt>Claims paid</dt><dd>{stats ? formatMockUsdc(stats.paidToClaimants) : "—"}
          {stats && <small>{formatMockUsdc(stats.returnedToSeller)} returned to seller</small>}</dd></div>
      </dl>
      <div className="seller-grid">
        <RegistrationForm key={localAddress} fee={fee} balance={data?.balance ?? null} arbiters={data?.approvedArbiters ?? []}
          ready={enabled && data?.approved === true} busy={busy} onRegister={register}>
          {activityPassportId === undefined ? notice : null}
        </RegistrationForm>
        <PassportList passports={data?.passports ?? null} seller={localAddress} loading={loading}
          busy={busy || !enabled} onAction={manage}
          activity={activityPassportId === undefined ? null : { id: activityPassportId, notice }} />
      </div>
    </main>
  );
}
