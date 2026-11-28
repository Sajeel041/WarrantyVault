"use client";

import { useRef, useState } from "react";
import { vaultChain, walletErrorMessage, withChainProvider } from "@/lib/blockchain";

export type TransactionState =
  | { phase: "idle" }
  | { phase: "signature" }
  | { phase: "pending"; hash: string }
  | { phase: "confirmed"; hash: string; blockNumber: number }
  | { phase: "failed"; message: string; hash?: string };

export function useLocalTransaction() {
  const [state, setState] = useState<TransactionState>({ phase: "idle" });
  const running = useRef(false);

  async function run(send: () => Promise<{ hash: string }>, onState?: (state: TransactionState) => void) {
    if (running.current) return false;
    running.current = true;
    let hash: string | undefined;
    function report(state: TransactionState) {
      setState(state);
      onState?.(state);
    }
    try {
      report({ phase: "signature" });
      ({ hash } = await send());
      const submittedHash = hash;
      report({ phase: "pending", hash: submittedHash });
      const receipt = await withChainProvider((provider) => provider.waitForTransaction(submittedHash, 1, 60_000));
      if (!receipt) throw new Error("Confirmation is not available yet. Check the transaction hash before retrying.");
      if (receipt.status !== 1) throw new Error(`${vaultChain.name} reverted this transaction.`);
      report({ phase: "confirmed", hash: receipt.hash, blockNumber: receipt.blockNumber });
      return true;
    } catch (error) {
      const fallback = hash ? `${vaultChain.name} could not confirm this transaction. Check its hash before retrying.` : "The wallet could not submit the transaction.";
      report({ phase: "failed", message: walletErrorMessage(error, fallback), hash });
      return false;
    } finally {
      running.current = false;
    }
  }

  return { state, run, busy: state.phase === "signature" || state.phase === "pending" };
}
