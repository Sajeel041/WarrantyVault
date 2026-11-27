# WarrantyVault architecture

This document records the project layout established during workspace setup. The contract interface and reserve accounting will be designed in Chunk 3.

| Directory | Purpose |
| --- | --- |
| `blockchain/` | The private CommonJS package for Solidity contracts, Hardhat tests, deployment scripts, and deployment manifests. |
| `frontend/` | The planned Next.js application for public verification and the seller, owner, arbiter, and admin workflows. |
| `docs/` | Architecture decisions and verified implementation progress. |

The project will use a local Hardhat chain for development and end-to-end testing before deploying to Avalanche Fuji. MockUSDC will fund and settle demonstration claims on both networks. The contract will track each device passport and its reserve. Private evidence and raw device identifiers will be kept off-chain.

## Blockchain development networks

| Hardhat network name | Chain ID | Use |
| --- | --- | --- |
| `hardhat` | `31337` | In-process chain used by default for local tests. It also powers the standalone Hardhat node. |
| `localhost` | `31337` | HTTP connection to the running node at `http://127.0.0.1:8545`. Scripts and browser wallets share the node's state while it runs. |
| `fuji` | `43113` | Avalanche Fuji C-Chain configuration for later testnet work. The environment template shows the default RPC URL. |

`blockchain/hardhat.config.js` pins Solidity to `0.8.24`, targets the Paris EVM instruction set, and enables the compiler optimizer with 200 runs. This keeps the build settings consistent across networks. The ethers plugin gives Hardhat scripts access to the configured network and its accounts.

Hardhat reads `blockchain/.env` for an optional Fuji RPC URL override and a dedicated Fuji signing key. `blockchain/.env.example` documents both variables. Fuji signing is disabled when the key field is blank. Keep the generated Hardhat development accounts on the local chain.

Run `npm.cmd exec --offline -- hardhat node --hostname 127.0.0.1 --port 8545` from `blockchain/` to start the local node. JSON-RPC is the HTTP interface clients use to read the chain and submit transactions. The node holds state in memory, so restarting it resets deployments, accounts, and transactions to the initial state.

## Demonstration payment token

`MockUSDC` uses OpenZeppelin's ERC-20 implementation for balances, transfers, and allowances. The token is named Mock USD Coin, has symbol `mUSDC`, and has no monetary value. It starts with zero supply. Anyone can call the public `faucet()` to mint a fixed 1,000 mUSDC to their own address each time.

Amounts on-chain are integers. With six decimals, `1 mUSDC` is `1,000,000` base units. Use `ethers.parseUnits(value, 6)` when preparing amounts for transactions and `ethers.formatUnits(amount, 6)` when displaying balances. A seller can use `approve` to set the amount a contract is allowed to spend on the seller's behalf. The approved contract can then use `transferFrom` within that allowance.

Hardhat generates the token's ABI in `blockchain/artifacts/contracts/MockUSDC.sol/MockUSDC.json`. The ABI describes the functions and events clients can use with a deployed token address. The current local address and deployment receipt are recorded in `docs/PROGRESS.md`.
