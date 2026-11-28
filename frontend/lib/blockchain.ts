import {
  BrowserProvider,
  Contract,
  FetchRequest,
  JsonRpcProvider,
  getAddress,
  keccak256,
  toQuantity,
  type Block,
  type ContractRunner,
  type Eip1193Provider,
  type JsonFragment,
  type JsonRpcSigner,
  type Provider,
} from "ethers";
import localDeployment from "@/contracts/31337.json";
import fujiDeployment from "@/contracts/43113.json";

type ContractManifest = { address: string; blockNumber: number; abi: JsonFragment[]; codeHash?: string };
type ContractManifests = { MockUSDC: ContractManifest; WarrantyVault: ContractManifest };
type Deployment = { chainId: number; rpcUrl: string; contracts: ContractManifests | null };

const network = process.env.NEXT_PUBLIC_WARRANTYVAULT_NETWORK ?? "localhost";
if (network !== "localhost" && network !== "fuji") {
  throw new Error("Set NEXT_PUBLIC_WARRANTYVAULT_NETWORK to localhost or fuji.");
}
if (network === "fuji" && fujiDeployment.chainId !== 43113) {
  throw new Error("The Fuji deployment bundle must use chain ID 43113.");
}

const deployment: Deployment = network === "fuji" ? fujiDeployment : localDeployment;

export const vaultChain = {
  name: network === "fuji" ? "Avalanche Fuji" : "Hardhat Local",
  id: BigInt(deployment.chainId),
  rpcUrl: deployment.rpcUrl,
  gasCurrency: network === "fuji" ? "Test AVAX" : "local test ETH",
  explorerUrl: network === "fuji" ? "https://build.avax.network/explorer/fuji/c-chain" : null,
};

const missingDeployment = `WarrantyVault has not been deployed on ${vaultChain.name} yet.`;
export const deploymentError = deployment.contracts ? null : missingDeployment;
export const diagnosisClaimsEnabled = deployment.contracts?.WarrantyVault.abi.some(
  ({ type, name }) => type === "function" && name === "approveDiagnosedClaim",
) ?? false;

function requireDeployment(): ContractManifests {
  if (!deployment.contracts) throw new Error(missingDeployment);
  return deployment.contracts;
}

type WalletEvent = "accountsChanged" | "chainChanged" | "disconnect";

export interface InjectedWallet extends Eip1193Provider {
  on?(event: WalletEvent, listener: () => void): void;
  removeListener?(event: WalletEvent, listener: () => void): void;
}

declare global {
  interface Window {
    ethereum?: InjectedWallet;
  }
}

export type WalletSession = { address: string | null; chainId: bigint | null };

export function getContracts(runner: ContractRunner) {
  const { MockUSDC, WarrantyVault } = requireDeployment();
  return {
    token: new Contract(MockUSDC.address, MockUSDC.abi, runner),
    vault: new Contract(WarrantyVault.address, WarrantyVault.abi, runner),
  };
}

export async function withChainProvider<T>(read: (provider: JsonRpcProvider) => Promise<T>, rpcUrl = vaultChain.rpcUrl): Promise<T> {
  requireDeployment();
  const request = new FetchRequest(rpcUrl);
  request.timeout = 6_000;
  const provider = new JsonRpcProvider(request, deployment.chainId, { staticNetwork: true });
  try {
    const chainId = await provider.send("eth_chainId", []);
    if (BigInt(chainId) !== vaultChain.id) throw new Error(`The RPC returned the wrong chain for ${vaultChain.name}.`);
    return await read(provider);
  } finally {
    provider.destroy();
  }
}

async function getLiveContracts(provider: Provider) {
  const contracts = getContracts(provider);
  const { MockUSDC, WarrantyVault } = requireDeployment();
  const [tokenCode, vaultCode] = await Promise.all([
    provider.getCode(MockUSDC.address),
    provider.getCode(WarrantyVault.address),
  ]);
  if (tokenCode === "0x" || vaultCode === "0x" ||
      (MockUSDC.codeHash && keccak256(tokenCode) !== MockUSDC.codeHash) ||
      (WarrantyVault.codeHash && keccak256(vaultCode) !== WarrantyVault.codeHash) ||
      getAddress(await contracts.vault.paymentToken()) !== getAddress(MockUSDC.address)) {
    throw new Error(`The deployment on ${vaultChain.name} does not match the contract addresses and bytecode in the app.`);
  }
  return contracts;
}

export type VaultSnapshot = ReturnType<typeof getContracts> & { block: Block; fromBlock: number };

export async function withVaultSnapshot<T>(read: (snapshot: VaultSnapshot) => Promise<T>, rpcUrl?: string) {
  return withChainProvider(async (provider) => {
    const fromBlock = requireDeployment().WarrantyVault.blockNumber;
    const block = await provider.getBlock("latest");
    if (!block || block.number < fromBlock) throw new Error(`The deployment block is unavailable on ${vaultChain.name}.`);
    return read({ ...await getLiveContracts(provider), block, fromBlock });
  }, rpcUrl);
}

export async function readContractOverview(address: string | null) {
  return withChainProvider(async (provider) => {
    const { token, vault } = await getLiveContracts(provider);
    const [symbol, decimals, fee, totalReserved, balance]: [string, bigint, bigint, bigint, bigint | null] =
      await Promise.all([
        token.symbol(),
        token.decimals(),
        vault.fee(),
        vault.totalReserved(),
        address ? token.balanceOf(address) : null,
      ]);
    return { address, symbol, decimals: Number(decimals), fee, totalReserved, balance };
  });
}

export async function readWalletSession(wallet: InjectedWallet): Promise<WalletSession> {
  const [accounts, chainId] = await Promise.all([
    wallet.request({ method: "eth_accounts" }),
    wallet.request({ method: "eth_chainId" }),
  ]);
  return {
    address: Array.isArray(accounts) && typeof accounts[0] === "string" ? getAddress(accounts[0]) : null,
    chainId: BigInt(chainId),
  };
}

export async function switchWalletNetwork(wallet: InjectedWallet) {
  try {
    await wallet.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toQuantity(vaultChain.id) }] });
  } catch (error) {
    if (errorCode(error) === 4902) {
      throw new Error(`Add ${vaultChain.name} to MetaMask with RPC ${vaultChain.rpcUrl} and chain ID ${vaultChain.id}.`);
    }
    throw error;
  }
}

export async function withWalletSigner<T>(wallet: InjectedWallet, expectedAddress: string, write: (signer: JsonRpcSigner) => Promise<T>) {
  requireDeployment();
  const provider = new BrowserProvider(wallet);
  try {
    await getLiveContractsOnWallet(provider);
    const current = await readWalletSession(wallet);
    if (current.chainId !== vaultChain.id) throw new Error(`Switch your wallet to ${vaultChain.name} before submitting a transaction.`);
    if (current.address !== expectedAddress) throw new Error("The active wallet account changed. Try again with the selected account.");
    return await write(await provider.getSigner(expectedAddress));
  } finally {
    provider.destroy();
  }
}

async function getLiveContractsOnWallet(provider: BrowserProvider) {
  if ((await provider.getNetwork()).chainId !== vaultChain.id) {
    throw new Error(`Switch your wallet to ${vaultChain.name} before submitting a transaction.`);
  }
  await getLiveContracts(provider);
}

function walletFailure(error: unknown) {
  if (typeof error !== "object" || error === null) return undefined;
  return error as {
    code?: number | string;
    event?: string;
    response?: { statusCode?: number };
    info?: { error?: { code?: number }; responseStatus?: string };
    error?: { code?: number };
  };
}

function errorCode(error: unknown) {
  const failure = walletFailure(error);
  return failure?.info?.error?.code ?? failure?.error?.code ?? failure?.code;
}

export function walletErrorMessage(error: unknown, fallback: string) {
  const failure = walletFailure(error);
  const code = errorCode(error);
  if (code === 4001 || failure?.code === "ACTION_REJECTED") return "You declined the request in your wallet. Start it again when you’re ready.";
  if (code === -32002) return "Open your wallet to finish the existing request.";
  if (failure?.code === "INSUFFICIENT_FUNDS") return `This account needs ${vaultChain.gasCurrency} to pay for gas.`;
  if (code === 4100) return "Allow this site to access your selected account in your wallet.";
  if (code === 4900) return "Your wallet is disconnected. Open it and reconnect.";
  if (code === 4901 || failure?.event === "changed") return `Switch your wallet to ${vaultChain.name} and check the selected account.`;
  const responseStatus = failure?.info?.responseStatus;
  if (code === -32005 || failure?.response?.statusCode === 429 || (typeof responseStatus === "string" && responseStatus.startsWith("429"))) {
    return `${vaultChain.name} reached its request limit. Wait a moment and try again.`;
  }
  if (failure?.code === "TIMEOUT") return `${vaultChain.name} took too long to respond. Try again in a moment.`;
  if (failure?.code === "NETWORK_ERROR" || failure?.code === "SERVER_ERROR") {
    return `Could not reach ${vaultChain.name}. Check the connection and try again.`;
  }
  if (failure?.code === "NONCE_EXPIRED" || failure?.code === "REPLACEMENT_UNDERPRICED") {
    return "Another transaction may already be using this account. Check your wallet’s activity before retrying.";
  }
  if (error instanceof Error && error.name === "Error" && code === undefined) return error.message;
  return fallback;
}
