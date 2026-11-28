const { ethers } = require("hardhat");
const { getLocalContext, readDeployment, isLiveDeployment } = require("./local-deployment");

async function main() {
  const context = await getLocalContext();
  const deployment = await readDeployment();
  if (!(await isLiveDeployment(deployment, context))) {
    throw new Error("The local deployment manifest does not match this node. Run scripts/deploy.js on localhost first.");
  }

  const { admin, seller, primaryArbiter, fallbackArbiter, treasury } = context.signers;
  const mockAddress = deployment.contracts.MockUSDC.address;
  const token = await ethers.getContractAt("MockUSDC", mockAddress);
  const vault = await ethers.getContractAt("WarrantyVault", deployment.contracts.WarrantyVault.address, admin);
  if (await vault.paymentToken() !== mockAddress || await vault.feeRecipient() !== treasury.address) {
    throw new Error("WarrantyVault payment token or treasury differs from the local deployment manifest.");
  }
  if (await vault.owner() !== admin.address) throw new Error("The configured local admin does not own WarrantyVault.");

  for (const [role, address] of Object.entries(context.accounts)) {
    if (await ethers.provider.getBalance(address) === 0n) throw new Error(`The ${role} account needs local test ETH.`);
  }

  if (!(await vault.approvedSellers(seller.address))) {
    await (await vault.setSeller(seller.address, true)).wait();
    console.log(`Approved seller ${seller.address}.`);
  }
  for (const arbiter of [primaryArbiter, fallbackArbiter]) {
    if (!(await vault.approvedArbiters(arbiter.address))) {
      await (await vault.setArbiter(arbiter.address, true)).wait();
      console.log(`Approved arbiter ${arbiter.address}.`);
    }
  }

  const registrationCost = ethers.parseUnits("20", 6) + await vault.fee();
  if (await token.balanceOf(seller.address) < registrationCost) {
    await (await token.connect(seller).faucet()).wait();
    console.log(`Funded seller ${seller.address} from the MockUSDC faucet.`);
  }
  const sellerBalance = await token.balanceOf(seller.address);
  if (sellerBalance < registrationCost) throw new Error("The seller balance is below the current demo registration cost.");

  console.table(context.accounts);
  console.log(`Local roles ready. Seller balance is ${ethers.formatUnits(sellerBalance, 6)} mUSDC.`);
}

main().catch((error) => {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
});
