const { ethers, network } = require("hardhat");
const { getDeploymentContext } = require("./deployment-context");

async function main() {
  if (network.name !== "fuji") throw new Error("Run the preflight with --network fuji.");
  const { accounts, chainId, signers } = await getDeploymentContext({ write: false });
  const [block, ...balances] = await Promise.all([
    ethers.provider.getBlockNumber(),
    ...Object.values(accounts).map((address) => ethers.provider.getBalance(address)),
  ]);
  console.log(`Verified Avalanche Fuji C-Chain ${chainId} at block ${block}.`);
  console.table(Object.entries(accounts).map(([role, address], index) => ({
    role, address, testAvax: ethers.formatEther(balances[index]),
  })));
  if (!signers.admin) console.log("The signing key is unloaded. Preflight used public wallet addresses.");
  if (balances[0] === 0n) console.log("Admin funding is pending. Obtain Test AVAX from the Fuji faucet before deployment.");
}

main().catch((error) => {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
});
