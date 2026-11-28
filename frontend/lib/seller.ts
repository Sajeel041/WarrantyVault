import { EventLog, isError } from "ethers";
import { withVaultSnapshot } from "@/lib/blockchain";
import { readPassport } from "@/lib/passport";

type SellerStats = {
  registeredCount: bigint;
  activatedCount: bigint;
  cancelledCount: bigint;
  reserveFunded: bigint;
  reserveLocked: bigint;
  paidToClaimants: bigint;
  returnedToSeller: bigint;
};

export async function readSellerDashboard(address: string) {
  return withVaultSnapshot(async ({ vault, token, block, fromBlock }) => {
    const atBlock = { blockTag: block.number };
    const [approved, balance, fee, stats, registrations, approvals]: [
      boolean, bigint, bigint, SellerStats, Awaited<ReturnType<typeof vault.queryFilter>>, Awaited<ReturnType<typeof vault.queryFilter>>,
    ] = await Promise.all([
      vault.approvedSellers(address, atBlock),
      token.balanceOf(address, atBlock),
      vault.fee(atBlock),
      vault.sellerStats(address, atBlock),
      vault.queryFilter(vault.filters.DeviceRegistered(null, address), fromBlock, block.number),
      vault.queryFilter(vault.filters.ArbiterApprovalSet(), fromBlock, block.number),
    ]);

    const arbiterApprovals = new Map<string, boolean>();
    for (const event of approvals) {
      if (event instanceof EventLog) arbiterApprovals.set(event.args.arbiter, event.args.approved);
    }
    const approvedArbiters = [...arbiterApprovals]
      .filter(([arbiter, permitted]) => permitted && arbiter !== address)
      .map(([arbiter]) => arbiter);

    const ids = registrations.filter((event) => event instanceof EventLog).map((event) => BigInt(event.args.tokenId));
    const passports = await Promise.all(ids.reverse().map((id) => readPassport(vault, id, block.number)));
    return { approved, balance, fee, stats, passports, approvedArbiters };
  });
}

export type SellerDashboardData = Awaited<ReturnType<typeof readSellerDashboard>>;

const contractErrors: Record<string, string> = {
  DuplicateCommitment: "That device commitment is already registered.",
  SellerNotApproved: "This wallet needs seller approval before registering devices.",
  ArbiterNotApproved: "An arbiter is no longer approved. Refresh the dashboard and select another.",
  FeeAboveLimit: "The registration fee increased. Refresh the quote and try again.",
  ERC20InsufficientBalance: "Your MockUSDC balance is below the registration total.",
  ERC20InsufficientAllowance: "The funding allowance is too low. Submit again to approve it.",
  DeviceNotRegistered: "This passport has already been activated or cancelled.",
  WarrantyNotExpired: "The warranty is still active at the latest block.",
  ClaimAlreadyPending: "A pending claim keeps this reserve locked.",
  NoReserveRemaining: "This passport has no reserve remaining to withdraw.",
};

export async function sendSellerTransaction(send: () => Promise<{ hash: string }>) {
  try {
    return await send();
  } catch (error) {
    if (isError(error, "CALL_EXCEPTION")) {
      const name = error.revert?.name;
      if (name && Object.hasOwn(contractErrors, name)) throw new Error(contractErrors[name]);
    }
    throw error;
  }
}
