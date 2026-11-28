const { ethers } = require("hardhat");
const { getDeploymentContext, readDeployment, isLiveDeployment } = require("./deployment-context");

async function main() {
  const context = await getDeploymentContext();
  const deployment = await readDeployment(context.chainId);
  if (!(await isLiveDeployment(deployment, context))) {
    throw new Error(`The deployment manifest does not match ${context.network}. Run scripts/deploy.js on the same network first.`);
  }

  const { admin, seller, primaryArbiter, fallbackArbiter, treasury } = context.accounts;
  const mockAddress = deployment.contracts.MockUSDC.address;
  const token = await ethers.getContractAt("MockUSDC", mockAddress, context.signers.admin);
  const vault = await ethers.getContractAt("WarrantyVault", deployment.contracts.WarrantyVault.address, context.signers.admin);
  if (await vault.paymentToken() !== mockAddress || await vault.feeRecipient() !== treasury) {
    throw new Error("WarrantyVault payment token or treasury differs from the deployment manifest.");
  }
  if (await vault.owner() !== admin) throw new Error("The configured admin does not own WarrantyVault.");

  if (context.network === "localhost") {
    for (const [role, address] of Object.entries(context.accounts)) {
      if (await ethers.provider.getBalance(address) === 0n) throw new Error(`The ${role} account needs local test ETH.`);
    }
  }

  if (!(await vault.approvedSellers(seller))) {
    await (await vault.setSeller(seller, true)).wait();
    console.log(`Approved seller ${seller}.`);
  }
  for (const arbiter of [primaryArbiter, fallbackArbiter]) {
    if (!(await vault.approvedArbiters(arbiter))) {
      await (await vault.setArbiter(arbiter, true)).wait();
      console.log(`Approved arbiter ${arbiter}.`);
    }
  }

  const registrationCost = ethers.parseUnits("20", 6) + await vault.fee();
  const balanceBefore = await token.balanceOf(seller);
  if (balanceBefore < registrationCost) {
    if (context.signers.seller) {
      await (await token.connect(context.signers.seller).faucet()).wait();
    } else {
      const faucetAmount = ethers.parseUnits("1000", 6);
      const seedTarget = registrationCost > faucetAmount ? registrationCost : faucetAmount;
      const needed = seedTarget - balanceBefore;
      const adminBalance = await token.balanceOf(admin);
      if (adminBalance + faucetAmount < needed) throw new Error("The admin needs more MockUSDC to cover the seller's registration cost.");
      if (adminBalance < needed) await (await token.faucet()).wait();
      await (await token.transfer(seller, needed)).wait();
    }
    console.log(`Funded seller ${seller} from the MockUSDC faucet.`);
  }
  const sellerBalance = await token.balanceOf(seller);
  if (sellerBalance < registrationCost) throw new Error("The seller balance is below the current demo registration cost.");

  console.table(context.accounts);
  console.log(`${context.network} roles ready. Seller balance is ${ethers.formatUnits(sellerBalance, 6)} mUSDC.`);
}

main().catch((error) => {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
});
