import { isError } from "ethers";

const contractErrors: Record<string, string> = {
  DuplicateCommitment: "That device commitment is already registered.",
  SellerNotApproved: "This wallet needs seller approval before registering devices.",
  ArbiterNotApproved: "An arbiter is no longer approved. Refresh the dashboard and select another.",
  InvalidArbiterPair: "Choose two different arbiters whose wallets are separate from the seller.",
  FeeAboveLimit: "The registration fee increased. Refresh the quote and try again.",
  ERC20InsufficientBalance: "Your MockUSDC balance is below the registration total.",
  ERC20InsufficientAllowance: "The funding allowance is too low. Submit again to approve it.",
  DeviceNotRegistered: "This passport has already been activated or cancelled.",
  NotRegistrationSeller: "Connect the wallet that registered this passport.",
  InvalidBuyer: "Enter a buyer wallet address different from the seller wallet.",
  WarrantyNotExpired: "The warranty is still active at the latest block.",
  ClaimAlreadyPending: "This passport already has a pending claim.",
  NoReserveRemaining: "This passport has no reserve remaining.",
  DeviceNotActivated: "The seller must activate this warranty first.",
  NotPassportOwner: "This account no longer owns the passport. Refresh and check its current holder.",
  WarrantyExpired: "This warranty has expired. New claims are closed.",
  InvalidEvidenceHash: "Attach the supporting evidence again and retry.",
  InvalidClaimDetailsHash: "Submit the fault details with the claim.",
  PassportTransferLocked: "Transfers unlock after activation and once pending claims are resolved.",
  ERC721IncorrectOwner: "This account no longer owns the passport. Refresh and check its current holder.",
  ERC721InvalidReceiver: "The recipient wallet could not receive this passport.",
  OwnableUnauthorizedAccount: "Connect the contract owner to change approvals and fees.",
  ClaimNotPending: "This claim was already resolved. Refresh to see the decision.",
  ClaimNotFound: "Refresh the dashboard and choose an existing claim.",
  ClaimantCannotArbitrate: "A different assigned arbiter must decide a claim you filed.",
  NotAssignedArbiter: "An assigned arbiter must decide this claim.",
  FallbackNotEligible: "The fallback waiting period is still in effect at the latest block.",
  InvalidEligibleRepairCost: "Enter a positive eligible repair cost.",
  InvalidDecisionHash: "Enter the decision notes or rejection reason and retry.",
  PassportCancelled: "This registration was cancelled. Its repair history is archived.",
  NotServiceArbiter: "An assigned arbiter must record this repair.",
  OwnerCannotRecordService: "A different assigned arbiter must record repairs on a device you own.",
};

export async function sendVaultTransaction(send: () => Promise<{ hash: string }>) {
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
