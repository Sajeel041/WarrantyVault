"use client";

import { isError } from "ethers";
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
      if (!receipt) throw new Error("Confirmation is taking longer than expected.");
      if (receipt.status !== 1) {
        report({ phase: "failed", hash, message: `${vaultChain.name} rejected this transaction. Refresh the dashboard to check the current state.` });
        return false;
      }
      report({ phase: "confirmed", hash: receipt.hash, blockNumber: receipt.blockNumber });
      return true;
    } catch (error) {
      const fallback = hash
        ? `Could not confirm this transaction on ${vaultChain.name}.`
        : "Could not submit the transaction. Check your wallet’s activity before retrying.";
      const message = hash && isError(error, "TIMEOUT") ? "Confirmation is taking longer than expected." : walletErrorMessage(error, fallback);
      const check = vaultChain.explorerUrl ? "Check the Fuji Explorer link before retrying." : "Check the transaction in your wallet before retrying.";
      report({ phase: "failed", message: hash ? `${message} ${check}` : message, hash });
      return false;
    } finally {
      running.current = false;
    }
  }

  return { state, run, busy: state.phase === "signature" || state.phase === "pending" };
}
