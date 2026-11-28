import { EventLog, formatUnits, isError } from "ethers";
import deployment from "@/contracts/31337.json";
import { getLocalContracts, withLocalProvider } from "@/lib/blockchain";

export enum CoverageStatus {
  Funded,
  Active,
  Exhausted,
  Expired,
  Cancelled,
}

type DeviceDetails = {
  model: string;
  grade: bigint;
  expiresAt: bigint;
  reserveRemaining: bigint;
  pendingClaimId: bigint;
};

export type SellerPassport = {
  id: bigint;
  device: DeviceDetails;
  owner: string;
  status: CoverageStatus;
};

type SellerStats = {
  registeredCount: bigint;
  activatedCount: bigint;
  cancelledCount: bigint;
  reserveFunded: bigint;
  reserveLocked: bigint;
  paidToClaimants: bigint;
  returnedToSeller: bigint;
};

export function formatMockUsdc(amount: bigint) {
  return `${formatUnits(amount, 6)} mUSDC`;
}

export async function readSellerDashboard(address: string) {
  return withLocalProvider(async (provider) => {
    const { vault, token } = getLocalContracts(provider);
    const { blockNumber: fromBlock } = deployment.contracts.WarrantyVault;
    const block = await provider.getBlock("latest");
    if (!block || block.number < fromBlock) throw new Error("The local deployment is out of date. Redeploy and seed the contracts.");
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
    const passports = await Promise.all(ids.reverse().map(async (id): Promise<SellerPassport> => {
      const [device, owner, status]: [DeviceDetails, string, bigint] = await vault.getPassport(id, atBlock);
      return { id, device, owner, status: Number(status) as CoverageStatus };
    }));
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
