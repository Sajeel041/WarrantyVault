const fs = require("node:fs/promises");
const path = require("node:path");
const { ethers, network } = require("hardhat");

const chainId = 31337;
const rpcUrl = "http://127.0.0.1:8545";
const contractNames = ["MockUSDC", "WarrantyVault"];
const deploymentPath = path.join(__dirname, "..", "deployments", `${chainId}.json`);
const accountRoles = ["admin", "seller", "buyer", "primaryArbiter", "fallbackArbiter", "secondBuyer", "treasury"];

async function getLocalContext() {
  if (network.name !== "localhost" || network.config.url !== rpcUrl) {
    throw new Error("Use --network localhost with the local Hardhat node at http://127.0.0.1:8545.");
  }
  const currentNetwork = await ethers.provider.getNetwork();
  if (currentNetwork.chainId !== BigInt(chainId)) {
    throw new Error(`Expected local chain ${chainId}, received ${currentNetwork.chainId}.`);
  }

  const genesis = await ethers.provider.getBlock(0);
  if (!genesis?.hash) throw new Error("Could not read the local genesis block.");

  const wallets = await ethers.getSigners();
  if (wallets.length < accountRoles.length) throw new Error("The local node must have at least seven unlocked accounts.");

  const signers = Object.fromEntries(accountRoles.map((role, index) => [role, wallets[index]]));
  const accounts = Object.fromEntries(Object.entries(signers).map(([role, signer]) => [role, signer.address]));
  return { network: network.name, chainId, rpcUrl, genesisHash: genesis.hash, accounts, signers };
}

async function readDeployment() {
  try {
    return JSON.parse(await fs.readFile(deploymentPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function isLiveDeployment(deployment, context) {
  if (deployment?.chainId !== context.chainId || deployment.genesisHash !== context.genesisHash) return false;
  if (accountRoles.some((role) => deployment.accounts?.[role] !== context.accounts[role])) return false;

  for (const name of contractNames) {
    const contract = deployment.contracts?.[name];
    if (!ethers.isAddress(contract?.address)) return false;

    const code = await ethers.provider.getCode(contract.address);
    if (code === "0x" || ethers.keccak256(code) !== contract.codeHash) return false;
  }
  return true;
}

module.exports = { contractNames, deploymentPath, getLocalContext, readDeployment, isLiveDeployment };
