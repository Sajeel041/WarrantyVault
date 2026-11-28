import type { Log } from "ethers";
import { withVaultSnapshot } from "@/lib/blockchain";
import { currentApprovals } from "@/lib/role-approvals";

export async function readAdminDashboard(address: string) {
  return withVaultSnapshot(async ({ vault, token, block, fromBlock }) => {
    const atBlock = { blockTag: block.number };
    const [owner, fee, feeRecipient, totalReserved, registrationLogs, claimLogs, sellerLogs, arbiterLogs]: [
      string, bigint, string, bigint, Log[], Log[], Log[], Log[],
    ] = await Promise.all([
      vault.owner(atBlock), vault.fee(atBlock), vault.feeRecipient(atBlock), vault.totalReserved(atBlock),
      vault.queryFilter(vault.filters.DeviceRegistered(), fromBlock, block.number),
      vault.queryFilter(vault.filters.ClaimFiled(), fromBlock, block.number),
      vault.queryFilter(vault.filters.SellerApprovalSet(), fromBlock, block.number),
      vault.queryFilter(vault.filters.ArbiterApprovalSet(), fromBlock, block.number),
    ]);
    const treasuryBalance: bigint = await token.balanceOf(feeRecipient, atBlock);
    return {
      owner, authorized: owner === address, fee, feeRecipient, totalReserved, treasuryBalance, blockNumber: block.number,
      registrations: registrationLogs.length, claims: claimLogs.length,
      sellers: currentApprovals(sellerLogs, "seller"), arbiters: currentApprovals(arbiterLogs, "arbiter"),
    };
  });
}
