"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { JsonRpcSigner } from "ethers";
import {
  vaultChain, readContractOverview, readWalletSession, switchWalletNetwork, walletErrorMessage, withWalletSigner,
  type InjectedWallet, type WalletSession,
} from "@/lib/blockchain";
import { useLocalTransaction, type TransactionState } from "@/lib/use-local-transaction";

type ChainRead =
  | { status: "loading" }
  | { status: "ready"; data: Awaited<ReturnType<typeof readContractOverview>> }
  | { status: "error"; message: string };

export type WalletWrite = (signer: JsonRpcSigner) => Promise<{ hash: string }>;

type WalletContextValue = {
  available: boolean | null;
  session: WalletSession;
  walletBusy: boolean;
  walletError: string | null;
  chain: ChainRead;
  balance: bigint | null;
  transaction: TransactionState;
  transactionBusy: boolean;
  updateWallet: (action: "connect" | "switch") => Promise<void>;
  refresh: () => void;
  runTransaction: (write: WalletWrite, onState?: (state: TransactionState) => void) => Promise<boolean>;
};

const emptySession: WalletSession = { address: null, chainId: null };
const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const walletRef = useRef<InjectedWallet | null>(null);
  const walletRevision = useRef(0);
  const walletAction = useRef(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [session, setSession] = useState<WalletSession>(emptySession);
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [chain, setChain] = useState<ChainRead>({ status: "loading" });
  const [readRevision, setReadRevision] = useState(0);
  const transaction = useLocalTransaction();
  const readAddress = session.chainId === vaultChain.id ? session.address : null;

  const syncWallet = useCallback(async (wallet: InjectedWallet) => {
    const revision = ++walletRevision.current;
    try {
      const current = await readWalletSession(wallet);
      if (revision === walletRevision.current) setSession(current);
    } catch (error) {
      if (revision !== walletRevision.current) return;
      setSession(emptySession);
      setWalletError(walletErrorMessage(error, "Could not read the wallet's active network or account."));
    }
  }, []);

  useEffect(() => {
    const wallet = window.ethereum;
    setAvailable(Boolean(wallet));
    if (!wallet) return;
    walletRef.current = wallet;

    const changed = () => {
      setWalletError(null);
      void syncWallet(wallet);
    };
    const disconnected = () => {
      walletRevision.current += 1;
      setSession(emptySession);
    };

    wallet.on?.("accountsChanged", changed);
    wallet.on?.("chainChanged", changed);
    wallet.on?.("disconnect", disconnected);
    void syncWallet(wallet);

    return () => {
      walletRevision.current += 1;
      walletRef.current = null;
      wallet.removeListener?.("accountsChanged", changed);
      wallet.removeListener?.("chainChanged", changed);
      wallet.removeListener?.("disconnect", disconnected);
    };
  }, [syncWallet]);

  useEffect(() => {
    let current = true;
    setChain({ status: "loading" });
    void readContractOverview(readAddress).then((data) => {
      if (current) setChain({ status: "ready", data });
    }, (error: unknown) => {
      if (current) setChain({ status: "error", message: walletErrorMessage(error, `Could not reach ${vaultChain.name}.`) });
    });
    return () => { current = false; };
  }, [readAddress, readRevision]);

  function refresh() {
    setReadRevision((revision) => revision + 1);
  }

  async function updateWallet(action: "connect" | "switch") {
    const wallet = walletRef.current;
    if (!wallet || walletAction.current) return;
    walletAction.current = true;
    setWalletBusy(true);
    setWalletError(null);
    try {
      if (action === "connect") await wallet.request({ method: "eth_requestAccounts" });
      else await switchWalletNetwork(wallet);
      await syncWallet(wallet);
    } catch (error) {
      setWalletError(walletErrorMessage(error, "Could not complete the wallet request."));
    } finally {
      walletAction.current = false;
      setWalletBusy(false);
    }
  }

  async function runTransaction(write: WalletWrite, onState?: (state: TransactionState) => void) {
    const wallet = walletRef.current;
    const { address } = session;
    const confirmed = await transaction.run(() => {
      if (!wallet || !address) throw new Error("Connect a wallet before submitting a transaction.");
      return withWalletSigner(wallet, address, write);
    }, onState);
    if (confirmed) refresh();
    return confirmed;
  }

  const balance = chain.status === "ready" && chain.data.address === readAddress ? chain.data.balance : null;
  return (
    <WalletContext.Provider value={{
      available, session, walletBusy, walletError, chain, balance, refresh, updateWallet, runTransaction,
      transaction: transaction.state, transactionBusy: transaction.busy,
    }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const wallet = useContext(WalletContext);
  if (!wallet) throw new Error("useWallet must be used within WalletProvider.");
  return wallet;
}
