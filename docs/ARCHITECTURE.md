# WarrantyVault architecture

This document covers the development environment and the WarrantyVault contract design.

| Directory | Purpose |
| --- | --- |
| `blockchain/` | The private CommonJS package for Solidity contracts, Hardhat tests, deployment scripts, and deployment manifests. |
| `frontend/` | The Next.js application for public verification and the seller, owner, arbiter, and admin workflows. |
| `docs/` | Architecture decisions and verified implementation progress. |

The project uses Hardhat for local development and end-to-end testing. The second deployment runs on Avalanche Fuji C-Chain. Each chain has its own MockUSDC instance for funding and settling demo claims and its own WarrantyVault state for device passports and reserves. Private evidence and raw device identifiers are kept off-chain.

## Frontend structure

The Next.js App Router serves the landing page, public passport verification, and dedicated seller, owner, arbiter, and admin dashboards. The landing page accepts a passport ID directly and offers a shortcut to a real passport when the selected deployment has a featured ID. The Fuji bundle features Passport #1 from the end-to-end demo. The wallet dialog reads coverage totals for the selected chain and handles signed MockUSDC faucet transactions.

| Path | Purpose |
| --- | --- |
| `frontend/app/` | Shared layout, landing page, public `/verify` route, and the seller, owner, arbiter, and admin routes. |
| `frontend/app/globals.css` | Tailwind and shared colors, typography, buttons, and responsive layout styles. |
| `frontend/components/` | Navigation, wallet dialog, passport lookup and history, shared loading states, and role dashboards. |
| `frontend/lib/` | Wallet and chain access, transaction handling, dashboard reads, and server-side evidence services. |
| `frontend/contracts/` | Chain-specific contract addresses and ABIs from the deployment script. |
| `frontend/public/images/` | Bundled landing page photography. |

Run `npm.cmd run dev` from `frontend/` and open `http://127.0.0.1:3000`. Use the Node.js version range in `frontend/package.json` for built-in SQLite support. Use `npm.cmd run typecheck` to check TypeScript and `npm.cmd run build` to verify production output. Manrope and the hero image are served locally. The shared layout adapts the navigation, dashboard forms, and public passport card for small screens. [Setup and verification](../README.md#run-the-app)

### Wallet and contract access

`frontend/lib/blockchain.ts` selects a deployment bundle using the build-time `NEXT_PUBLIC_WARRANTYVAULT_NETWORK` setting. `localhost` is the default and selects `frontend/contracts/31337.json`. `fuji` selects the public deployment in `frontend/contracts/43113.json`. A bundle with `contracts: null` displays an undeployed message and skips contract requests. The frontend uses the public RPC in the selected bundle and checks the chain ID and deployed bytecode hashes. `BrowserProvider` checks the wallet's chain and account before obtaining a signer. `WalletProvider` shares the active session across routes and refreshes data on account and network changes. The transaction hook tracks confirmations through the selected chain and refreshes balances once the receipt succeeds. On Fuji, the shared receipt links to the confirmed transaction in Avalanche Builder Hub.

Wallet and dashboard actions show pending confirmation, success, and actionable errors. If a transaction was submitted and its confirmation lookup fails, the status keeps its hash so the user can check it before retrying. On Fuji, that hash links to the explorer.

| Term | What it does here |
| --- | --- |
| Provider | Connects the app to a blockchain and relays requests. The public provider connects to the selected deployment's RPC. |
| Wallet | Manages accounts and asks the user to authorize signatures. MetaMask is an example. |
| Signer | Represents an authorized wallet account and submits transactions from that address. |
| ABI | Describes a contract's functions and events so ethers can encode calls and decode replies. |
| Contract address | Identifies the deployed instance that receives a call on a specific chain. |
| Read operation | Queries existing chain state, such as a token balance. |
| Write transaction | Requests a signature and updates chain state when mined successfully. |
| Transaction receipt | Reports the mined result with the transaction hash, block, status, and event logs. |

To try the faucet, use a browser with MetaMask and the Hardhat Local network configured below. Open **Connect wallet**, approve **Connect browser wallet**, and switch to Hardhat Local if prompted by the app. Select **Mint 1,000 mUSDC** and confirm the transaction in the wallet. The dialog displays the receipt block and hash when confirmed.

### Seller dashboard

Open `/seller` with the seeded seller account on Hardhat Local. `DeviceRegistered` events discover the seller's passports and `ArbiterApprovalSet` events provide the current arbiter choices. The dashboard queries those logs from the vault's deployment block. The fee, balance, seller totals, and passport status and ownership are read at the same block. **Refresh** and confirmed transactions update the view.

Registration uses an approved seller's server-derived IMEI commitment by default. It also accepts a precomputed commitment or generates a random value for a local demo. The seller dashboard uploads the inspection file and UTF-8 warranty terms before requesting the registration signature. The transaction contains their SHA-256 hashes.

The registration form shows the reserve, fee, and total funding. It checks seller and arbiter approvals, duplicate commitments, and token balance, then requests a MockUSDC approval for the funding total when the allowance is too low. After approval confirms, the wallet submits `registerDevice` with the quoted fee as its maximum. The seller can start coverage by delivering an unsold passport to the buyer or cancel the unsold registration to refund its reserve. The dashboard offers withdrawal when coverage is expired, a reserve remains, and there is no pending claim.

### Public passport verification

`/verify?passport=<id>` validates the ID as a positive `uint256` before making RPC calls. On a valid lookup, the browser reads `getPassport`, `getClaims`, and `getHistory` at one block on the selected chain. On Fuji, the displayed block number links to the explorer. Missing passports and RPC problems have separate messages. The QR code encodes the absolute verification URL for the current app origin. A device scanning it needs access to that origin. Public history displays on-chain hashes and transaction data.

### Owner dashboard

`/owner` discovers passport IDs from incoming ERC-721 `Transfer` events and checks each current holder at the same block. It reads claim and repair histories for the connected wallet's passports. Remaining days, claim eligibility, and transfer availability reflect the latest observed block. The buyer selects a fault category, describes the issue, and attaches evidence. The browser stages the private details and file, then submits the two returned hashes in `fileClaim`.

Owners transfer via `safeTransferFrom` after first-sale activation and once any pending claim is resolved. The contract enforces those restrictions. The same passport, original dates, remaining reserve, and history pass to the recipient. The workspace tracks transaction receipts and refreshes ownership and coverage after confirmation.

### Arbiter and admin dashboards

`/arbiter` uses original `DeviceRegistered` assignments and reads pending claims and repair histories at a single block. Primary arbiters can decide eligible claims immediately. Fallback arbiters use the contract's seven-day delay, measured from the claim filing block timestamp. A change to current arbiter approval affects new assignments. Existing assignments follow the original contract rules.

An assigned human arbiter opens the private fault details and supporting documents, inspects the device, and decides whether its warranty covers the fault. For an approved repair the arbiter records the eligible cost and sees a payout preview capped by the current device reserve. The contract recalculates that cap when settling. Public history shows the eligible repair cost and actual payment for approved claims. The browser hashes decision notes and rejection reasons. Completed repair documents are uploaded before signing the transaction that records their hash.

Assigned arbiters can also compare local copies of documents against the on-chain SHA-256 hashes. Matching text is previewed in the browser, and supported PDFs and images can open locally.

`/admin` reads contract ownership, the current fee, the treasury token balance, locked reserves, and registration, claim, and approval events. The contract owner can approve or disable a seller or arbiter for future registrations and assignments, and update the fee. The controls follow the connected role, and the contract enforces `onlyOwner` on each write.

### Private evidence storage

The Node route handlers under `/api/evidence` use a server-issued wallet challenge bound to the app origin, address, and chain ID. The nonce is valid for five minutes and is consumed on success. The signed-in wallet receives an HTTP-only, same-site cookie valid for 15 minutes. With Postgres configured, challenge consumption and session creation share one transaction, and the database stores SHA-256 hashes of session tokens. Each document request checks the session and reads the relevant roles and hashes directly from the selected deployment. [Sign-In with Ethereum specification](https://eips.ethereum.org/EIPS/eip-4361)

| Document | Upload permission | Read permission |
| --- | --- | --- |
| Inspection and warranty terms | Approved registration seller | Original seller, current holder, and assigned arbiters |
| Claim details and evidence | Current holder with active coverage and no pending claim | Original claimant and assigned arbiters, including after resale |
| Repair record | Assigned arbiter eligible to record the repair | Original seller, current holder, and assigned arbiters |

Uploads accept PDF, PNG, JPEG, WebP, and UTF-8 text up to 5 MiB per file. Warranty terms use UTF-8 text. The server checks content and calculates SHA-256 before writing the exact bytes by uploader and digest. The browser checks those hashes before signing. For reads, the server gets the authorized uploader and digest from the contract and verifies the stored bytes against that digest. The dashboard repeats the check before showing or downloading the document. The same comparison works with an existing local copy.

The server also validates the fault category and the 2,000-character description limit. With `WARRANTYVAULT_DATABASE_URL` set, the server stores claim details in the private Postgres schema `warrantyvault_private`. Local development defaults to the schema version 1 SQLite file `claim-details.sqlite`. Each row is scoped to the chain, vault, passport, claimant, and evidence hash. The server uses those values, the category, description, and a random salt to derive a versioned SHA-256 commitment. A repeated upload with the same scope and details reuses its hash. Postgres uses a fixed-length fingerprint for the unique index and verifies the exact details and commitment after lookup. An authorized read follows an existing on-chain claim and recomputes the commitment before returning the details. The contract validates that both commitments are present. The arbiter evaluates the underlying material. [Postgres migration and import instructions](../README.md#move-claim-details-to-supabase)

With Supabase Storage configured, the browser uploads directly to a private bucket using signed links limited to staging paths for its wallet and action. The finalization request rechecks on-chain permissions, validates the exact staged bytes, and writes immutable objects by uploader and digest. This keeps evidence bodies outside Vercel's request size limit. For a download, the app resolves the document from on-chain state, checks permission, and verifies the stored bytes before issuing a 60-second signed link. The dashboard verifies the downloaded bytes again. [Hosted setup](../README.md#host-private-documents-and-wallet-sign-in) · [Supabase signed uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) · [Vercel function limits](https://vercel.com/docs/functions/limitations)

The local file store defaults to `frontend/.warrantyvault-private/`, which Git and production file tracing exclude. `WARRANTYVAULT_DATA_DIR` can point to an absolute private directory outside the app's public and build directories. Local sessions use process memory when the database URL is empty. The server normally uses the RPC in the selected deployment bundle. The server-only `WARRANTYVAULT_RPC_URL` override must reach the selected chain and contract pair.

Back up private evidence and the existing IMEI commitment key. Hosted deployments use the server-only `WARRANTYVAULT_IMEI_KEY` for consistent device commitments. Include SQLite in backups when it is the active claim database. Unlinked uploads and claim drafts can remain if a transaction is abandoned. Earlier registrations can still be verified from a matching local copy. The public lookup reads on-chain data.

### Local end-to-end test

`frontend/test/local-e2e.test.cjs` exercises the production build through Chrome and verifies the resulting balances and contract state. Playwright Core uses installed Google Chrome. A test wallet submits transactions and signs evidence messages through unlocked Hardhat development accounts. Expected contract reverts are checked with `staticCall` using the intended sender. [Playwright browser channels](https://playwright.dev/docs/browsers#google-chrome--microsoft-edge)

The fixture starts fresh Hardhat and Next.js processes on separate loopback ports. It deploys the compiled contracts at the addresses and block numbers in the local frontend bundle. It then builds a temporary frontend copy with the diagnosis ABI and that chain's RPC and bytecode hashes. The fixture keeps its documents, SQLite database, and commitment key in temporary storage and clears them after shutting down its processes.

With Google Chrome and both packages' npm dependencies installed, run these commands from the repository root.

```powershell
Push-Location blockchain
npm.cmd exec -- hardhat compile
Pop-Location
Push-Location frontend
npm.cmd run test:e2e
Pop-Location
```

The command exercises registration, wallet-free verification, activation, a 12 mUSDC diagnosis and payout, resale, and the 8 mUSDC expiry refund. It also verifies a 30 mUSDC diagnosis capped at a 20 mUSDC reserve, private-detail access, commitment integrity, and upload validation.

## Blockchain development networks

| Hardhat network name | Chain ID | Use |
| --- | --- | --- |
| `hardhat` | `31337` | In-process chain used by default for local tests. It also powers the standalone Hardhat node. |
| `localhost` | `31337` | HTTP connection to the running node at `http://127.0.0.1:8545`. Scripts and browser wallets share the node's state while it runs. |
| `fuji` | `43113` | Public Avalanche Fuji C-Chain. Transactions and addresses are publicly observable, persist on the network, and use Test AVAX for gas. |

`blockchain/hardhat.config.js` pins Solidity to `0.8.24`, targets the Paris EVM instruction set, and enables the compiler optimizer with 200 runs. This keeps the build settings consistent across networks. The ethers plugin gives Hardhat scripts access to the configured network and its accounts.

Hardhat reads `blockchain/.env` for the optional Fuji RPC URL override, seven distinct public role addresses, and a dedicated admin signing key. `blockchain/.env.example` documents the inputs. Fuji signing is disabled when the key field is blank. Keep the generated Hardhat development accounts on the local chain.

Run `npm.cmd exec --offline -- hardhat node --hostname 127.0.0.1 --port 8545` from `blockchain/` to start the local node. JSON-RPC is the HTTP interface clients use to read the chain and submit transactions. The node holds state in memory, so restarting it resets deployments, accounts, and transactions to the initial state.

### Deploy and seed the local node

With the local node running, execute these commands from `blockchain/`.

```powershell
npm.cmd exec --offline -- hardhat compile
npm.cmd exec --offline -- hardhat run --no-compile scripts/deploy.js --network localhost
npm.cmd exec --offline -- hardhat run --no-compile scripts/seed.js --network localhost
```

`deploy.js` deploys a matched MockUSDC and WarrantyVault pair with a 2 mUSDC initial registration fee. It writes `blockchain/deployments/31337.json` with the public role addresses, deployment transaction hashes and blocks, and hashes used to identify the chain and contract builds. It also exports `frontend/contracts/31337.json` with the RPC settings, contract addresses, deployed bytecode hashes, and ABIs. The script checks the genesis block and deployed bytecode before reusing the pair. After a node reset or an approved deployment change, rerun deployment and seeding to regenerate both files.

`frontend/contracts/WarrantyVault.abi.json` is the diagnosis ABI without deployment coordinates. Regenerate it after compiling with `node scripts/export-vault-abi.js` from `blockchain/`. The current local demo bundle still points to the earlier vault. The app can read its existing claim history, and the new claim actions require a matching diagnosis-enabled deployment. The contract is immutable. Existing passports, claims, and funds stay with their original vault when a new pair is deployed.

The first seven unlocked Hardhat accounts are the admin, seller, buyer, primary arbiter, fallback arbiter, second buyer, and treasury, in that order. `seed.js` checks their local test ETH balances, approves the seller and both arbiters, and uses the MockUSDC faucet when the seller's balance falls below the cost of one 20 mUSDC demo reserve plus the current fee. The buyer wallets use their local test ETH for gas. The treasury receives registration fees once devices are registered.

### Prepare Avalanche Fuji

| Wallet setting | Value |
| --- | --- |
| Network name | Avalanche Fuji C-Chain |
| Chain ID | `43113` (`0xa869`) |
| RPC URL | `https://api.avax-test.network/ext/bc/C/rpc` |
| Currency symbol | `AVAX` |
| Block explorer | `https://explorer-test.avax.network/c-chain` |

Fuji uses Test AVAX to pay transaction fees. WarrantyVault uses its separate MockUSDC token (`mUSDC`) for registration fees, funded reserves, and claim payouts. Both currencies in this setup are for testing. [Avalanche network parameters](https://build.avax.network/docs/primary-network)

From `blockchain/`, `npm.cmd run preflight:fuji` reads the live chain ID and gas balances using public addresses. A blank `FUJI_PRIVATE_KEY` supports this read-only check. The seven `*_ADDRESS` entries in `.env` identify the deployment admin, seller, two buyers, two arbiters, and treasury. The admin needs Test AVAX first. The seller, buyers, and arbiters need it when they send their own demo transactions.

On Windows, `& .\scripts\fuji-wallets.ps1 -Action Prepare` creates or reuses the dedicated test wallets and writes their public addresses to a new `.env` when needed. Private keys are encrypted for the current Windows user and computer under `%LOCALAPPDATA%\WarrantyVault\fuji\wallets.json`. `-Action Verify` checks that each protected key derives its recorded address. For a local MetaMask import, use `-Action CopyKey -Role seller` or the corresponding role, then paste directly into MetaMask. Keep the wallet store and keys out of Git and chat.

Sign in to Builder Hub, connect the dedicated test wallet, and claim Test AVAX for the Fuji C-Chain. The preflight shows whether it arrived. [Official Fuji faucet](https://build.avax.network/console/primary-network/faucet) · [Builder Hub wallet and faucet guide](https://build.avax.network/academy/avalanche-l1/avalanche-fundamentals/03-multi-chain-architecture-intro/06-setup-core)

The approved deployment step uses the existing `deploy.js` and `seed.js` commands with `--network fuji`. A Fuji write requires `FUJI_ALLOW_TRANSACTIONS=1` for the command, a matching admin signer and a positive Test AVAX balance. `-Action LoadAdmin` loads the protected admin key into the current PowerShell process for that step. Close the shell or remove that environment variable after use. The scripts verify chain ID before sending and write Fuji deployment information to `blockchain/deployments/43113.json` and `frontend/contracts/43113.json`. The client bundle records a pinned public RPC and omits any private override. If the vault transaction fails after MockUSDC deploys, rerunning with the same settings resumes from the verified MockUSDC address. The Fuji seed script uses the admin signer to approve roles and send test MockUSDC to the seller.

### Deployed Fuji contracts

| Contract | Address | Creation block |
| --- | --- | --- |
| MockUSDC | [`0x3d692520BF1B151E0fc862323F5F52416662d738`](https://build.avax.network/explorer/fuji/c-chain/address/0x3d692520BF1B151E0fc862323F5F52416662d738) | [61768401](https://build.avax.network/explorer/fuji/c-chain/tx/0xf236dc029964e527c71855efae08a9b28730b93a191df62c1dfbb71584308786) |
| WarrantyVault | [`0xBCc749DcEf9b69ea87FCCD3c864E682B24B7fb4e`](https://build.avax.network/explorer/fuji/c-chain/address/0xBCc749DcEf9b69ea87FCCD3c864E682B24B7fb4e) | [61768404](https://build.avax.network/explorer/fuji/c-chain/tx/0xf2fc06bdb6c16600a34525a609cab9dd2a6553aa1bb9a23d428ae760ea4677e0) |

Avalanche Builder Hub independently matched both deployed runtimes against their Hardhat compiler inputs. RPC checks confirmed the creation receipts, vault owner, payment token, treasury, and 2 mUSDC registration fee. Deployment and seeding used the verified PublicNode Fuji RPC after the official endpoint rate-limited preflight. The Fuji frontend bundle also uses PublicNode because it returned both contract state and the dashboard event logs.

Select `NEXT_PUBLIC_WARRANTYVAULT_NETWORK=fuji` before building or starting the Fuji frontend. The app's evidence service still uses the host's private files and SQLite. A Node host with a persistent private directory can use that configuration for the testnet demo.

### Connect MetaMask to the local node

1. In the MetaMask extension on the same computer, open **All networks** from the Tokens tab, then **Manage networks** and **Add a custom network**. Save the settings below and switch to the saved network. [MetaMask network guide](https://support.metamask.com/configure/networks/how-to-add-a-custom-network-rpc/#adding-a-network-manually)

   | Setting | Value |
   | --- | --- |
   | Network name | Hardhat Local |
   | RPC URL | `http://127.0.0.1:8545` |
   | Chain ID | `31337` |
   | Currency symbol | `ETH` |

2. Match the role's public address under `accounts` in `blockchain/deployments/31337.json` to the address printed by the local Hardhat node. Open the account selector and choose **Add wallet**, then **Import an account**. Paste the matching development key directly into MetaMask and confirm the displayed public address matches the manifest. Use a separate browser profile for local development. Keep Hardhat keys exclusive to this local chain and out of Git and chat. [MetaMask account import guide](https://support.metamask.io/managing-my-wallet/accounts-and-addresses/how-to-import-an-account/#import-using-a-private-key)

For the node started in the background during setup, open its startup log locally with PowerShell to find the matching development account. A node started from a terminal already prints the account list there.

```powershell
$wvNodeLog = Get-ChildItem -LiteralPath ([System.IO.Path]::GetTempPath()) -Directory -Filter 'warrantyvault-hardhat-*' |
  Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'stdout.log') } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if ($wvNodeLog) { notepad (Join-Path $wvNodeLog.FullName 'stdout.log') }
```

## Demonstration payment token

`MockUSDC` uses OpenZeppelin's ERC-20 implementation for balances, transfers, and allowances. The token is named Mock USD Coin, has symbol `mUSDC`, and has no monetary value. It starts with zero supply. Anyone can call the public `faucet()` to mint a fixed 1,000 mUSDC to their own address each time.

Amounts on-chain are integers. With six decimals, `1 mUSDC` is `1,000,000` base units. Use `ethers.parseUnits(value, 6)` when preparing amounts for transactions and `ethers.formatUnits(amount, 6)` when displaying balances. A seller can use `approve` to set the amount a contract is allowed to spend on the seller's behalf. The approved contract can then use `transferFrom` within that allowance.

Hardhat generates the token's ABI in `blockchain/artifacts/contracts/MockUSDC.sol/MockUSDC.json`. The ABI describes the functions and events clients can use with a deployed token address. The current local address and deployment transaction are recorded in `blockchain/deployments/31337.json`.

## WarrantyVault contract design

One Solidity contract will mint ERC-721 passports and hold the MockUSDC that funds them. A passport's token ID links its current owner, registration, reserve, warranty dates, claims, and service history. The phone purchase is handled outside this contract.

| Solidity concept | How WarrantyVault uses it |
| --- | --- |
| Storage | The permanent on-chain state that holds records and balances between transactions. |
| Struct | A group of related fields. A `Device` groups the data needed to verify one passport. |
| Mapping | A keyed lookup. For example, a token ID retrieves its device, and an IMEI commitment retrieves a token ID. |
| Enum | A fixed set of values. `ClaimStatus` distinguishes pending, approved, and rejected claims. |
| Modifier | A reusable check around a function. `onlyOwner` restricts admin calls, and `nonReentrant` blocks a guarded function from being entered again during an external call. |
| Event | A log for wallets and the frontend to discover successful changes. The contract uses storage and ERC-721 ownership to enforce its rules. |

### Roles and permission changes

| Actor | Authority |
| --- | --- |
| Platform admin | Sets seller approvals, arbiter approvals, and the current registration fee. Ownership uses OpenZeppelin `Ownable2Step` so a new admin accepts the transfer. |
| Approved seller | Registers and funds devices. The original seller recorded per device can activate or cancel its unsold registration, and collect its unused reserve after expiry. |
| Current passport owner | Files claims during coverage and may transfer an activated passport when its claim slot is clear. ERC-721 approved operators may transfer under the same restrictions. Filing a claim requires the owner wallet. |
| Assigned arbiters | The primary and fallback can settle claims under the rules below and append authenticated service records. Both have to be approved when the seller registers the device. |
| Public reader | Can inspect the passport, history, and funded reserve without authenticating a wallet. |

Seller and arbiter approvals govern future registrations and assignments. Existing devices retain their original seller and the two arbiter assignments authorized at registration. This prevents an admin approval change from interrupting a funded warranty. A removed arbiter retains authority on those existing assignments, so vetting the assigned pair is important. The two arbiter addresses must differ from each other and from the original seller. These address checks establish on-chain separation of roles. Independent operation by those parties depends on off-chain vetting.

### Data model and storage

Amounts are `uint256` values in mUSDC base units. Durations are `uint64` seconds and timestamps are `uint256` seconds. The contract uses `block.timestamp` from the chain for deadlines. Token and claim IDs start at `1`. A zero ID means there is no matching record or pending claim.

```solidity
enum DeviceState { Unregistered, Registered, Activated, Cancelled }
enum CoverageStatus { Funded, Active, Exhausted, Expired, Cancelled }
enum ConditionGrade { Unspecified, A, B, C }
enum ClaimStatus { None, Pending, Approved, Rejected }

struct RegisterDeviceParams {
    bytes32 imeiCommitment;
    string model;
    ConditionGrade grade;
    bytes32 inspectionHash;
    bytes32 termsHash;
    uint64 warrantyDurationSeconds;
    uint256 reserve;
    address primaryArbiter;
    address fallbackArbiter;
    uint256 maxFee;
}

struct Device {
    bytes32 imeiCommitment;
    string model;
    ConditionGrade grade;
    bytes32 inspectionHash;
    bytes32 termsHash;
    address seller;
    address primaryArbiter;
    address fallbackArbiter;
    uint256 registeredAt;
    uint64 warrantyDurationSeconds;
    uint256 activatedAt;
    uint256 expiresAt;
    uint256 initialReserve;
    uint256 reserveRemaining;
    uint256 pendingClaimId;
    DeviceState state;
}

struct Claim {
    uint256 id;
    uint256 tokenId;
    address claimant;
    bytes32 evidenceHash;
    bytes32 detailsHash;
    uint256 filedAt;
    ClaimStatus status;
    uint256 eligibleRepairCost;
    uint256 approvedAmount;
    bytes32 decisionHash;
    address resolvedBy;
    uint256 resolvedAt;
}

struct ServiceRecord {
    bytes32 recordHash;
    address arbiter;
    uint256 recordedAt;
}

struct SellerStats {
    uint256 registeredCount;
    uint256 activatedCount;
    uint256 cancelledCount;
    uint256 reserveFunded;
    uint256 reserveLocked;
    uint256 paidToClaimants;
    uint256 returnedToSeller;
}
```

| Mapping key | Stored value |
| --- | --- |
| Token ID | `Device` |
| IMEI commitment | Registered token ID, including a cancelled passport's archived ID |
| Claim ID | `Claim` |
| Token ID | Claim IDs in filing order and a separate `ServiceRecord` array in recording order |
| Seller address | Approval flag and a separate `SellerStats` record |
| Arbiter address | Approval flag for new assignments |

ERC-721 owns the token-to-holder mapping. The contract stores one immutable payment token and one immutable platform fee recipient. It also keeps the current fee, the next IDs, and `totalReserved` across devices. Seller counts are cumulative. A cancellation increases `cancelledCount` while preserving the registration count.

### Lifecycle and boundaries

| Stored state | Entry and allowed transitions |
| --- | --- |
| `Registered` | Registration pulls the full reserve and fee, then mints the passport to the seller. The seller can activate it for a buyer or cancel it. Ordinary transfers are blocked. |
| `Activated` | Activation sets the start and expiry once and safely transfers the passport to a different buyer address. Later transfers carry the existing dates, reserve, and history. Activated passports stay transferable after expiry when their claim slot is clear. |
| `Cancelled` | The original seller can cancel while the passport is still registered. The contract refunds the full reserve to that seller and burns the NFT. The issuance fee remains with the platform. The archived record remains public and its commitment stays registered, so that commitment cannot be relisted in this MVP. |

`getPassport` derives `CoverageStatus`. It returns funded before activation, active while `block.timestamp < expiresAt` and coverage remains, exhausted when coverage reaches zero before expiry, expired at or after `expiresAt`, and cancelled for an archived registration. `pendingClaimId` is separate so an expired warranty can still show an unresolved claim. For an archived passport, `getPassport` returns the record with a zero current owner. Standard `ownerOf` reverts for a burned or unknown token.

Use OpenZeppelin 5's ERC-721 `_update` hook to enforce activation and the pending-claim lock for both ordinary and safe transfers, including operator transfers. A move between two nonzero addresses requires the `Activated` state and an empty pending claim slot. Activation sets the dates and state before invoking the safe NFT transfer. Only the registration and cancellation paths mint and burn. A failed receiver callback rolls back the whole transaction. [OpenZeppelin ERC-721 v5.2.0 source](https://github.com/OpenZeppelin/openzeppelin-contracts/blob/v5.2.0/contracts/token/ERC721/ERC721.sol)

### Claims, arbitration, and service history

1. The current owner files with nonzero evidence and fault-details hashes. Filing requires an activated, unexpired warranty with a positive `reserveRemaining` and no pending claim. The contract records the claimant address, filing time, and claim ID, and locks passport transfers and reserve withdrawal while that claim is pending.
2. The assigned primary arbiter can decide immediately. The assigned fallback can decide starting at `filedAt + 7 days`, while the primary remains eligible. A claimant cannot decide their own claim, even if their address is an assigned arbiter. The first eligible decision recorded ends the pending state.
3. An eligible human arbiter approves with a nonzero decision hash and a positive eligible repair cost. The contract records the eligible cost and computes `min(eligibleRepairCost, reserveRemaining)` as the actual payout. It records the resolver and time, clears the pending claim slot, debits the device reserve and aggregate totals by the payout, and sends that amount directly to the recorded claimant. Rejection records a nonzero reason hash, resolver, and time, and clears the slot with zero payout. A resolved claim cannot be changed or settled again.
4. Claims filed before expiry remain eligible for resolution after expiry. There is no automatic dismissal or final timeout. The buyer keeps the right to a decision if arbitration takes longer than the warranty period. If both arbiters are unavailable, the seller's unused reserve stays locked until an eligible arbiter decides the claim. The admin has no substitute settlement power in this design.
5. Either assigned arbiter can append a completed repair record for a registered or activated passport, including after expiry. Service records include a nonzero document hash, the recorder's address, and the timestamp. A current owner cannot authenticate their own passport's service record. A claim decision and a repair record are separate actions.

### Reserve accounting and token handling

- Registration requires an approved seller, an unused nonzero commitment, a nonempty model, a specified grade, nonzero inspection and terms hashes, and positive coverage and duration. It snapshots the fee and requires `fee <= maxFee`. The seller approves the contract to collect `reserve + fee`. The contract records the device and its locked reserve, uses `SafeERC20.safeTransferFrom` to collect the full amount, verifies the exact balance increase, then sends the fee to the treasury and safely mints the passport. `maxFee` protects the seller's signed quote if the admin changes the fee before the transaction is mined.
- For every device, `initialReserve = reserveRemaining + cumulative claim payouts + refund returned to seller`. For every seller, `reserveFunded = reserveLocked + paidToClaimants + returnedToSeller`. `totalReserved` equals the sum of remaining device reserves, and the vault's ERC-20 balance is at least `totalReserved`. A direct token transfer to the vault adds no coverage.
- Approved claims debit only their own device. Rejection and resale consume zero reserve. On expiry, only the original seller may withdraw, and only if the device has no pending claim and has a positive remaining reserve. Withdrawal zeroes the reserve before paying it and preserves the passport and its history. A second withdrawal fails because the remaining reserve is zero.
- Fund movements use `SafeERC20`. Apply checks and update device, claim, and aggregate state before mutating token calls or safe NFT callbacks. Guard custom entry points that make those external calls with `nonReentrant`. A failed deposit, fee transfer, NFT delivery, payout, or refund reverts the transaction and its accounting changes together. [SafeERC20 v5.2.0 source](https://github.com/OpenZeppelin/openzeppelin-contracts/blob/v5.2.0/contracts/token/ERC20/utils/SafeERC20.sol) · [Solidity security considerations](https://docs.soliditylang.org/en/v0.8.24/security-considerations.html)
- Canonical reserve releases are an approved claim payment, an unsold registration refund, and an expired reserve withdrawal. The admin's fee and approval controls grant no reserve transfer authority. Deployment selects a fixed, standard ERC-20 with predictable transfers. This MVP uses MockUSDC.

### Interface and events

The constructor takes `(address initialOwner, IERC20 paymentToken_, address feeRecipient_, uint256 initialFee)`. It sets the NFT name to `WarrantyVault Passport` and symbol to `WVP`, and checks that the payment token is a contract and the treasury is a nonzero address distinct from the vault. The interface below lists the vault's domain-specific methods and events. OpenZeppelin supplies the inherited ERC-721 interface.

```solidity
interface IWarrantyVaultDesign is IERC721 {
    event SellerApprovalSet(address indexed seller, bool approved);
    event ArbiterApprovalSet(address indexed arbiter, bool approved);
    event FeeUpdated(uint256 previousFee, uint256 newFee);
    event DeviceRegistered(
        uint256 indexed tokenId, address indexed seller, bytes32 indexed commitment,
        address primaryArbiter, address fallbackArbiter, uint256 reserve, uint256 feePaid
    );
    event WarrantyActivated(uint256 indexed tokenId, address indexed buyer, uint256 activatedAt, uint256 expiresAt);
    event RegistrationCancelled(uint256 indexed tokenId, address indexed seller, uint256 refunded);
    event ClaimFiled(
        uint256 indexed claimId, uint256 indexed tokenId, address indexed claimant,
        bytes32 evidenceHash, bytes32 detailsHash, uint256 filedAt
    );
    event ClaimResolved(
        uint256 indexed claimId, uint256 indexed tokenId, address indexed arbiter,
        ClaimStatus status, uint256 eligibleRepairCost, uint256 approvedAmount, bytes32 decisionHash, uint256 resolvedAt
    );
    event ServiceRecordAdded(
        uint256 indexed tokenId, uint256 indexed recordIndex, address indexed arbiter,
        bytes32 recordHash, uint256 recordedAt
    );
    event ReserveWithdrawn(uint256 indexed tokenId, address indexed seller, uint256 amount);

    function setSeller(address seller, bool approved) external;
    function setArbiter(address arbiter, bool approved) external;
    function setFee(uint256 newFee) external;

    function registerDevice(RegisterDeviceParams calldata params) external returns (uint256 tokenId);
    function startWarranty(uint256 tokenId, address buyer) external;
    function cancelRegistration(uint256 tokenId) external;
    function withdrawReserve(uint256 tokenId) external;

    function fileClaim(uint256 tokenId, bytes32 evidenceHash, bytes32 detailsHash) external returns (uint256 claimId);
    function approveDiagnosedClaim(uint256 claimId, uint256 eligibleRepairCost, bytes32 decisionHash) external;
    function rejectClaim(uint256 claimId, bytes32 reasonHash) external;
    function addServiceRecord(uint256 tokenId, bytes32 recordHash) external;

    function getPassport(uint256 tokenId)
        external view returns (Device memory device, address currentOwner, CoverageStatus coverageStatus);
    function getClaim(uint256 claimId) external view returns (Claim memory);
    function getClaims(uint256 tokenId) external view returns (Claim[] memory);
    function getHistory(uint256 tokenId) external view returns (ServiceRecord[] memory);
    function tokenOfImei(bytes32 commitment) external view returns (uint256);
    function sellerStats(address seller) external view returns (SellerStats memory);

    function approvedSellers(address seller) external view returns (bool);
    function approvedArbiters(address arbiter) external view returns (bool);
    function fee() external view returns (uint256);
    function feeRecipient() external view returns (address);
    function paymentToken() external view returns (IERC20);
    function totalReserved() external view returns (uint256);
    function FALLBACK_DELAY() external view returns (uint256);
}
```

`registerDevice` groups form inputs in one tuple and returns the minted ID. `fileClaim` returns the created claim ID, and `getClaim` lets an arbiter open a single decision from an indexed claim event. Transaction clients obtain the IDs from `DeviceRegistered` and `ClaimFiled` in receipts. `getPassport`, `getClaims`, and `getHistory` use the existing token ID and reject unknown passports. `getClaims` and `getHistory` return ordered arrays for the MVP. Standard ERC-721 `Transfer` logs let the frontend discover current or former ownership. `DeviceRegistered` logs identify devices and their assigned arbiters. The frontend refetches contract state for the current owner, pending claim, and reserve. Histories can also be read by scanning logs over bounded block ranges.

### Public data and private evidence

The chain holds device commitments, model and condition, wallet addresses, funded balances, timestamps, and hashes that reference off-chain material. Raw IMEIs are processed transiently to derive device commitments. Evidence files, full warranty terms, photos, and diagnostics belong in private storage. Public verification uses a passport ID or QR code.

For device deduplication, the server derives a deterministic HMAC-SHA256 commitment from the canonical 15-digit IMEI and a server-only key. The approved seller sends the IMEI in the request body for processing. The server retains the key and returns the commitment. Plain IMEI hashes are vulnerable to guessing because IMEIs have a structured, limited input space. Commitments support deduplication, and physical authenticity requires an independent inspection. Use fictional IMEIs for demos. Preserve the key across restarts so the same input keeps the same commitment.

### Design walkthrough

The table traces a 90-day warranty with 20 mUSDC coverage and an illustrative 2 mUSDC registration fee. Every operation uses the same passport ID. The sample reserve amounts are displayed in mUSDC.

| Action | Result on this device |
| --- | --- |
| ShopX registers and pays 22 mUSDC | ShopX holds the NFT. The reserve is 20 and the treasury receives 2. The warranty clock has yet to start. |
| ShopX activates at time `t` for Buyer A | Buyer A holds the NFT. The expiry is `t + 90 days`, and the reserve is 20. |
| Buyer A files fault details and evidence | The reserve is still 20. A second filing, any passport transfer, and seller withdrawal are blocked while the claim is pending. |
| The primary approves an eligible repair cost of 12 | Buyer A receives 12. The reserve is 8 and the transfer lock is lifted. A second settlement of this claim fails. An eligible cost of 30 against the original 20 would pay 20. |
| Buyer A resells to Buyer B on day 40 | Buyer B inherits the same expiry, reserve of 8, and history. Buyer A loses claim-filing authority. |
| ShopX withdraws at or after expiry | ShopX receives the remaining 8 if no claim is pending. Buyer B keeps the passport and recorded history. |

If another passport has a reserve of 30, the first claim leaves total reserves at 38. Withdrawing the remaining 8 for the first passport leaves the other passport fully backed at 30. A claim filed just before expiry remains pending at expiry and still blocks that device's withdrawal. An eligible arbiter can then settle it, after which the seller can take the unused funds.
