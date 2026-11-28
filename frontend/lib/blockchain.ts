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
  type JsonRpcSigner,
  type Provider,
} from "ethers";
import deployment from "@/contracts/31337.json";

export const localChain = {
  name: "Hardhat Local",
  id: BigInt(deployment.chainId),
  rpcUrl: deployment.rpcUrl,
};

export const diagnosisClaimsEnabled = deployment.contracts.WarrantyVault.abi.some(
  ({ type, name }) => type === "function" && name === "approveDiagnosedClaim",
);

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

export function getLocalContracts(runner: ContractRunner) {
  const { MockUSDC, WarrantyVault } = deployment.contracts;
  return {
    token: new Contract(MockUSDC.address, MockUSDC.abi, runner),
    vault: new Contract(WarrantyVault.address, WarrantyVault.abi, runner),
  };
}

export async function withLocalProvider<T>(read: (provider: JsonRpcProvider) => Promise<T>, rpcUrl = localChain.rpcUrl): Promise<T> {
  const request = new FetchRequest(rpcUrl);
  request.timeout = 6_000;
  const provider = new JsonRpcProvider(request, deployment.chainId, { staticNetwork: true });
  try {
    const chainId = await provider.send("eth_chainId", []);
    if (BigInt(chainId) !== localChain.id) throw new Error("The local RPC is on the wrong chain.");
    return await read(provider);
  } finally {
    provider.destroy();
  }
}

async function getLiveContracts(provider: Provider) {
  const contracts = getLocalContracts(provider);
  const { MockUSDC, WarrantyVault } = deployment.contracts;
  const [tokenCode, vaultCode] = await Promise.all([
    provider.getCode(MockUSDC.address),
    provider.getCode(WarrantyVault.address),
  ]);
  if (tokenCode === "0x" || vaultCode === "0x" ||
      ("codeHash" in MockUSDC && keccak256(tokenCode) !== MockUSDC.codeHash) ||
      ("codeHash" in WarrantyVault && keccak256(vaultCode) !== WarrantyVault.codeHash) ||
      getAddress(await contracts.vault.paymentToken()) !== MockUSDC.address) {
    throw new Error("The local deployment is missing or out of date. Deploy and seed the contracts again.");
  }
  return contracts;
}

export type VaultSnapshot = ReturnType<typeof getLocalContracts> & { block: Block; fromBlock: number };

export async function withVaultSnapshot<T>(read: (snapshot: VaultSnapshot) => Promise<T>, rpcUrl?: string) {
  return withLocalProvider(async (provider) => {
    const fromBlock = deployment.contracts.WarrantyVault.blockNumber;
    const block = await provider.getBlock("latest");
    if (!block || block.number < fromBlock) throw new Error("The local deployment is out of date. Redeploy and seed the contracts.");
    return read({ ...await getLiveContracts(provider), block, fromBlock });
  }, rpcUrl);
}

export async function readLocalContracts(address: string | null) {
  return withLocalProvider(async (provider) => {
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

export async function switchWalletToLocal(wallet: InjectedWallet) {
  try {
    await wallet.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toQuantity(localChain.id) }] });
  } catch (error) {
    if (errorCode(error) === 4902) {
      throw new Error(`Add Hardhat Local to MetaMask with RPC ${localChain.rpcUrl} and chain ID ${localChain.id}.`);
    }
    throw error;
  }
}

export async function withLocalSigner<T>(wallet: InjectedWallet, expectedAddress: string, write: (signer: JsonRpcSigner) => Promise<T>) {
  const provider = new BrowserProvider(wallet);
  try {
    await getLiveContractsOnWallet(provider);
    const current = await readWalletSession(wallet);
    if (current.chainId !== localChain.id) throw new Error("Switch your wallet to Hardhat Local before submitting a transaction.");
    if (current.address !== expectedAddress) throw new Error("The active wallet account changed. Try again with the selected account.");
    return await write(await provider.getSigner(expectedAddress));
  } finally {
    provider.destroy();
  }
}

async function getLiveContractsOnWallet(provider: BrowserProvider) {
  if ((await provider.getNetwork()).chainId !== localChain.id) {
    throw new Error("Switch your wallet to Hardhat Local before submitting a transaction.");
  }
  await getLiveContracts(provider);
}

function errorCode(error: unknown) {
  if (typeof error !== "object" || error === null) return undefined;
  const failure = error as { code?: number | string; info?: { error?: { code?: number } } };
  return failure.info?.error?.code ?? failure.code;
}

export function walletErrorMessage(error: unknown, fallback: string) {
  const code = errorCode(error);
  if (code === 4001 || code === "ACTION_REJECTED") return "You declined the request in your wallet.";
  if (code === -32002) return "Open your wallet to finish the existing request.";
  if (code === "INSUFFICIENT_FUNDS") return "This account needs local test ETH to pay for gas.";
  if (error instanceof Error && error.name === "Error" && code === undefined) return error.message;
  return fallback;
}
