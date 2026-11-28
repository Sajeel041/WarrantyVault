const fs = require("node:fs/promises");
const path = require("node:path");
const { ethers, network } = require("hardhat");

const networks = {
  localhost: { chainId: 31337, rpcUrl: "http://127.0.0.1:8545" },
  fuji: { chainId: 43113, rpcUrl: "https://avalanche-fuji-c-chain-rpc.publicnode.com" },
};
const contractNames = ["MockUSDC", "WarrantyVault"];
const roleVariables = {
  admin: "FUJI_ADMIN_ADDRESS", seller: "FUJI_SELLER_ADDRESS", buyer: "FUJI_BUYER_ADDRESS",
  primaryArbiter: "FUJI_PRIMARY_ARBITER_ADDRESS", fallbackArbiter: "FUJI_FALLBACK_ARBITER_ADDRESS",
  secondBuyer: "FUJI_SECOND_BUYER_ADDRESS", treasury: "FUJI_TREASURY_ADDRESS",
};
const accountRoles = Object.keys(roleVariables);
const localAddresses = new Set(Object.values(require("../deployments/31337.json").accounts).map((address) => address.toLowerCase()));

function deploymentPath(chainId) {
  return path.join(__dirname, "..", "deployments", `${chainId}.json`);
}

function getFujiAddresses() {
  const accounts = Object.fromEntries(Object.entries(roleVariables).map(([role, field]) => {
    const value = process.env[field]?.trim();
    if (!value || !ethers.isAddress(value) || ethers.getAddress(value) === ethers.ZeroAddress) {
      throw new Error(`Set ${field} to a nonzero Fuji wallet address in blockchain/.env.`);
    }
    if (localAddresses.has(value.toLowerCase())) {
      throw new Error(`Use a dedicated Fuji wallet for ${field}. This address belongs to the local demo.`);
    }
    return [role, ethers.getAddress(value)];
  }));
  if (new Set(Object.values(accounts)).size !== accountRoles.length) throw new Error("Use distinct Fuji wallets for all seven roles.");
  return accounts;
}

async function getDeploymentContext({ write = true } = {}) {
  if (!Object.hasOwn(networks, network.name)) throw new Error("Select --network localhost or --network fuji.");
  const { chainId, rpcUrl } = networks[network.name];
  const isFuji = network.name === "fuji";
  if (isFuji && write && process.env.FUJI_ALLOW_TRANSACTIONS !== "1") {
    throw new Error("Fuji writes require FUJI_ALLOW_TRANSACTIONS=1 for the approved command.");
  }
  if (!isFuji && network.config.url !== rpcUrl) throw new Error("Use the configured Hardhat loopback node for localhost.");

  if (isFuji) {
    let endpoint;
    try { endpoint = new URL(network.config.url); } catch { throw new Error("Configure a valid HTTPS Fuji RPC URL."); }
    if (endpoint.protocol !== "https:") throw new Error("Configure an HTTPS RPC endpoint for Fuji.");
  }
  const actualChain = BigInt(await network.provider.send("eth_chainId"));
  if (actualChain !== BigInt(chainId)) {
    throw new Error(`Expected ${network.name} chain ${chainId}, received ${actualChain}.`);
  }

  const genesis = await ethers.provider.getBlock(0);
  if (!genesis?.hash) throw new Error("Could not read the local genesis block.");

  const wallets = await ethers.getSigners();
  if (isFuji) {
    const accounts = getFujiAddresses();
    const admin = wallets[0];
    if (write && !admin) throw new Error("Supply the dedicated Fuji admin signing key before enabling writes.");
    if (admin && admin.address !== accounts.admin) throw new Error("The Fuji signing key must match FUJI_ADMIN_ADDRESS.");
    if (write && await ethers.provider.getBalance(accounts.admin) === 0n) throw new Error("Fund the Fuji admin with Test AVAX before enabling writes.");
    return { network: network.name, chainId, rpcUrl, genesisHash: genesis.hash, accounts, signers: { admin } };
  }

  if (wallets.length < accountRoles.length) throw new Error("The local node must have at least seven unlocked accounts.");
  const signers = Object.fromEntries(accountRoles.map((role, index) => [role, wallets[index]]));
  const accounts = Object.fromEntries(Object.entries(signers).map(([role, signer]) => [role, signer.address]));
  return { network: network.name, chainId, rpcUrl, genesisHash: genesis.hash, accounts, signers };
}

async function readDeployment(chainId) {
  try {
    return JSON.parse(await fs.readFile(deploymentPath(chainId), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function isLiveDeployment(deployment, context, names = contractNames) {
  if (deployment?.chainId !== context.chainId || deployment.genesisHash !== context.genesisHash) return false;
  if (accountRoles.some((role) => deployment.accounts?.[role] !== context.accounts[role])) return false;

  for (const name of names) {
    const contract = deployment.contracts?.[name];
    if (!ethers.isAddress(contract?.address)) return false;

    const code = await ethers.provider.getCode(contract.address);
    if (code === "0x" || ethers.keccak256(code) !== contract.codeHash) return false;
  }
  return true;
}

module.exports = { contractNames, deploymentPath, getDeploymentContext, readDeployment, isLiveDeployment };
