"use client";

import { useEffect, useRef, useState } from "react";
import { useWallet, type WalletWrite } from "@/components/wallet-provider";
import { vaultChain, walletErrorMessage } from "@/lib/blockchain";
import type { TransactionState } from "@/lib/use-local-transaction";
import { sendVaultTransaction } from "@/lib/vault-transaction";

type WorkspaceRead<T> = { address: string; key: string } & ({ data: T } | { error: string });
export type WorkspaceActivity = { address: string; title: string; target?: string } &
  ({ transaction: TransactionState } | { error: string });

export function useWalletWorkspace<T>(read: (address: string) => Promise<T>) {
  const wallet = useWallet();
  const address = wallet.session.chainId === vaultChain.id ? wallet.session.address : null;
  const [snapshot, setSnapshot] = useState<WorkspaceRead<T> | null>(null);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<WorkspaceActivity | null>(null);
  const [working, setWorking] = useState(false);
  const actionLock = useRef(false);
  const confirmedHash = wallet.transaction.phase === "confirmed" ? wallet.transaction.hash : "";
  const key = `${revision}:${confirmedHash}`;
  const current = address && snapshot?.address === address ? snapshot : null;
  const data = current && "data" in current ? current.data : null;
  const error = current && "error" in current && current.key === key ? current.error : null;
  const loading = Boolean(address && current?.key !== key);
  const busy = working || wallet.transactionBusy;
  const activity = notice?.address === address ? notice : null;

  useEffect(() => {
    if (!address) return;
    const account = address;
    let active = true;
    void read(account).then((data) => {
      if (active) setSnapshot({ address: account, key, data });
    }, (error: unknown) => {
      if (active) setSnapshot({ address: account, key, error: walletErrorMessage(error, `Could not read this workspace from ${vaultChain.name}.`) });
    });
    return () => { active = false; };
  }, [address, key, read]);

  function refresh() {
    setRevision((previous) => previous + 1);
    wallet.refresh();
  }

  async function perform(title: string, prepare: () => WalletWrite | Promise<WalletWrite>, target?: string) {
    if (!address || !data || loading || actionLock.current || wallet.transactionBusy) return false;
    actionLock.current = true;
    setWorking(true);
    const action = { address, title, target };
    setNotice({ ...action, transaction: { phase: "idle" } });
    try {
      const write = await prepare();
      let reported = false;
      const confirmed = await wallet.runTransaction((signer) => sendVaultTransaction(() => write(signer)), (transaction) => {
        reported = true;
        setNotice({ ...action, transaction });
      });
      if (!reported) setNotice({ ...action, error: "Wait for the current wallet transaction to finish, then try again." });
      return confirmed;
    } catch (error) {
      setNotice({ ...action, error: walletErrorMessage(error, "The transaction could not be prepared.") });
      return false;
    } finally {
      setRevision((previous) => previous + 1);
      actionLock.current = false;
      setWorking(false);
    }
  }

  return { wallet, address, data, error, loading, busy, activity, refresh, perform };
}
