"use client";

import { useRef, useState } from "react";
import { walletErrorMessage, withLocalProvider } from "@/lib/blockchain";

export type TransactionState =
  | { phase: "idle" }
  | { phase: "signature" }
  | { phase: "pending"; hash: string }
  | { phase: "confirmed"; hash: string; blockNumber: number }
  | { phase: "failed"; message: string; hash?: string };

export function useLocalTransaction() {
  const [state, setState] = useState<TransactionState>({ phase: "idle" });
  const running = useRef(false);

  async function run(send: () => Promise<{ hash: string }>) {
    if (running.current) return false;
    running.current = true;
    let hash: string | undefined;
    try {
      setState({ phase: "signature" });
      ({ hash } = await send());
      const submittedHash = hash;
      setState({ phase: "pending", hash: submittedHash });
      const receipt = await withLocalProvider((provider) => provider.waitForTransaction(submittedHash, 1, 60_000));
      if (!receipt) throw new Error("Confirmation is not available yet. Check the transaction hash before retrying.");
      if (receipt.status !== 1) throw new Error("The local chain reverted this transaction.");
      setState({ phase: "confirmed", hash: receipt.hash, blockNumber: receipt.blockNumber });
      return true;
    } catch (error) {
      const fallback = hash ? "The local chain could not confirm this transaction. Check its hash before retrying." : "The wallet could not submit the transaction.";
      setState({ phase: "failed", message: walletErrorMessage(error, fallback), hash });
      return false;
    } finally {
      running.current = false;
    }
  }

  return { state, run, busy: state.phase === "signature" || state.phase === "pending" };
}
