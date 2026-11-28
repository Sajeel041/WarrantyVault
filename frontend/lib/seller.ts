import { EventLog } from "ethers";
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
