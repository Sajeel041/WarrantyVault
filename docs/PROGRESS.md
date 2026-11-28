# WarrantyVault progress

## Current chunk

Chunks 0–16 and 18–22 are complete. MockUSDC and WarrantyVault are deployed and source-verified on Avalanche Fuji. The polished frontend and presentation materials are ready for the testnet demo.

## Completed work

- Created `blockchain/`, `frontend/`, and `docs/`, with `contracts/`, `scripts/`, `test/`, and `deployments/` under `blockchain/`.
- Initialized `blockchain/` as a private CommonJS npm package. The manifest pins the five direct dependencies, and `package-lock.json` records the resolved versions for reproducible installs.
- Added root ignore rules for local environment files, installed packages, and generated output. Environment templates and deployment manifests can be tracked.
- Recorded the initial project layout in `docs/ARCHITECTURE.md`.
- Configured Solidity `0.8.24`, the ethers plugin, and the `hardhat`, `localhost`, and `fuji` networks. Added `blockchain/.env.example` with an empty signing key field.
- Started and verified the local Hardhat node on `127.0.0.1:8545`.
- Implemented and deployed the six-decimal MockUSDC token. Its public `faucet()` gives the caller 1,000 mUSDC per request. OpenZeppelin ERC-20 handles transfers and spending approvals.
- Designed WarrantyVault's ERC-721 passport, device and claim lifecycle, reserve accounting, permissions, storage, interface, and events in `docs/ARCHITECTURE.md`.
- Implemented funded passport registration in `blockchain/contracts/WarrantyVault.sol`. Admins manage seller and arbiter approvals and the fee. An approved seller pays the reserve and fee in one registration transaction, and receives an ERC-721 passport with publicly readable registration details.
- Implemented first-sale warranty activation, the pre-activation transfer lock, resale with the original dates and reserve, and cancellation of unsold registrations with a reserve refund.
- Implemented owner claim filing, claim history, the pending-claim transfer lock, and assigned-arbiter settlement with a seven-day fallback window.
- Implemented expired reserve withdrawals to the original seller and append-only repair history from assigned arbiters. Claim payouts, cancellation refunds, and expiry refunds share reserve debit logic for the device, vault, and seller totals.
- Verified the contract requirements with a forced Solidity build and 68 passing tests. Added regression checks for cross-seller reserve isolation and rollback when an ERC-20 reports a failed transfer.
- Deployed the two-contract demo to the standalone local node, published the manifest and frontend ABIs, and seeded the seller and arbiter roles.
- Initialized the Next.js frontend, shared navigation and styling, responsive landing page, passport lookup entry, and four dashboard routes.
- Connected the wallet dialog to the local contracts and added browser wallet authorization, network switching, balances, and the MockUSDC faucet.
- Built the seller dashboard for funded registration, first-sale activation, unsold cancellation, eligible reserve withdrawal, and live seller statistics.
- Added wallet-free public passport verification with on-chain claims and repair history, coverage limits, and QR codes.
- Built the owner dashboard with wallet-specific passports, claim submission, repair history, and resale transfers.
- Completed the arbiter and admin dashboards for assigned claims, repair records, approvals, and fee configuration.
- Added wallet-authorized private evidence uploads and retrieval, file integrity checks, and server-side IMEI commitments.
- Added and ran the repeatable local browser test for the complete funded warranty lifecycle.
- Switched claims to human diagnosis, added private SQLite claim details, and verified that the contract caps the payout at the remaining device reserve.
- Prepared the Fuji network, dedicated test wallets, read-only preflight, deployment scripts, and frontend network selection.
- Deployed the diagnosis-enabled vault and MockUSDC to Fuji, verified both contract sources in the explorer, and seeded the demo roles.
- Verified one complete Fuji warranty through the frontend with six transactions and no admin gas spend. Connected Fuji receipts and public passport block numbers to Avalanche Builder Hub.
- Redesigned the landing page and public passport, polished dashboard and wallet states, and prepared the project README, demo walkthrough, and submission copy.

## Installed toolchain

| Tool or package | Version | Purpose |
| --- | --- | --- |
| Node.js | `24.5.0` | Runs the blockchain tools and the frontend's built-in SQLite module. |
| npm | `11.5.1` | Installs dependencies and manages the lockfile. |
| Git for Windows | `2.47.0.windows.2` | Version control. |
| `hardhat` | `2.26.3` | Local blockchain, Solidity compilation, and contract testing. |
| `@nomicfoundation/hardhat-ethers` | `3.0.8` | Connects ethers to Hardhat's network and accounts. |
| `ethers` | `6.13.5` | Reads blockchain data and builds transactions. |
| `@openzeppelin/contracts` | `5.2.0` | Reusable Solidity building blocks for tokens and access control. |
| `dotenv` | `16.6.1` | Loads local environment variables for scripts and configuration. |

## Chunk 0 verification and troubleshooting

| Check | Result |
| --- | --- |
| `npm.cmd ls --depth=0` | Passed. All five packages match their exact pins. |
| `node_modules\.bin\hardhat.cmd --version` from `blockchain/` | Passed. Hardhat reported `2.26.3`. |
| Node.js module load | Passed. Hardhat's native EDR engine and ethers loaded on Windows. |
| Manifest and lockfile review | Passed. The direct pins match, and package URLs use the public npm registry over HTTPS. |
| `git check-ignore` in a temporary repository | Passed. Seven example paths were ignored and four were eligible for tracking, including `.env.example` and a deployment manifest. |
| `git status --short --branch` in the workspace | At Chunk 0, the workspace was outside a Git repository. |

The setup used `New-Item`, `npm.cmd init -y`, and `npm.cmd pkg set 'private=true' --json`. A later npm metadata edit hit a write permission error, so the manifest was updated directly. The five pins were written together and installed using one `npm.cmd install`. The first registry request was denied in the sandbox. The same install succeeded after a network-enabled retry with a temporary npm cache. A first Git ignore probe exposed Windows carriage returns in the paths passed via standard input. Passing the paths as arguments resolved the check.

All setup checks passed after the retries.

## Chunk 1 verification and troubleshooting

| Check | Result |
| --- | --- |
| Load the configuration and ethers plugin with `node -e` | Passed. Verified Solidity `0.8.24`, Paris EVM target, optimizer settings, the local and Fuji chain IDs, an empty Fuji signer list, and the RPC URL override. |
| Parse `blockchain/.env.example` with dotenv | Passed. The Fuji URL is present and the private key field is empty. |
| Start Hardhat with `node --hostname 127.0.0.1 --port 8545` through its installed CLI | Passed. The process listened only on the loopback address. |
| Query JSON-RPC with `Invoke-RestMethod` | Passed. `eth_chainId` returned `0x7a69` (`31337`), `eth_blockNumber` returned `0x0`, and `eth_accounts` returned 20 addresses. `eth_getBalance` confirmed 10,000 local test ETH in the first account. |
| Connect with `ethers.JsonRpcProvider` from a separate PowerShell command | Passed. The provider reached chain `31337` at block `0` after the startup command exited. |

The first configuration check failed because the sandbox restricted writes to Hardhat's Windows per-user settings directory. The same checks and node startup passed after a permission-enabled retry. Chunk 1 used the existing dependencies.

## Chunk 2 verification and troubleshooting

| Check | Result |
| --- | --- |
| `npm.cmd exec --offline -- hardhat compile` | Passed. Solidity `0.8.24` compiled MockUSDC and its five imported sources with the Paris EVM target. |
| `npm.cmd exec --offline -- hardhat test --no-compile test/MockUSDC.test.js` and `npm.cmd exec --offline -- hardhat test` | All six tests passed in both runs. They cover metadata and zero initial supply, repeatable faucet minting, transfers, allowances, delegated transfers, and rejected overspending. |
| Inspect the generated artifact with `ethers.Interface` | Passed. The artifact contains deployable bytecode, the faucet and ERC-20 functions, and the `Transfer` and `Approval` events. |
| One-off deployment with `HARDHAT_NETWORK=localhost` | Passed. Deployed bytecode matches the compiled artifact, and on-chain metadata matches the token specification. |
| Submit local faucet, transfer, approval, and delegated transfer transactions | All four receipts succeeded. After minting 1,000 mUSDC, transferring 20, approving 12, and spending 5 from the allowance, the seller held 975 mUSDC and the buyer held 25 mUSDC. The remaining allowance was 7 mUSDC and total supply was 1,000 mUSDC. |
| Read the live deployment from a separate ethers JSON-RPC connection | Passed. The receipt, bytecode, symbol, decimals, and total supply matched. |

The default sandbox blocked creation of Hardhat's Windows compiler cache. The compile retry with access to that cache fetched Solidity `0.8.24` from Hardhat's configured compiler host and compiled successfully. Chunk 2 used the existing dependencies.

### Chunk 2 standalone MockUSDC deployment

| Field | Value |
| --- | --- |
| Network | Hardhat `localhost`, chain ID `31337` |
| Address | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| Deployment transaction | `0xa191ed3f2d3f28fd6bc8d4584e330a5789e1593a1c60a2a17b08748a2c04e89c` |
| Deployment block | `1` |
| ABI | `blockchain/artifacts/contracts/MockUSDC.sol/MockUSDC.json` under the `abi` property |

This early token deployment and its sample balances belong to the local node session used in Chunk 2. The frontend export contains the paired deployment documented in Chunk 9.

## Chunk 3 design verification

| Check | Result |
| --- | --- |
| Solidity `0.8.24` with `--standard-json` | Compiled the documented structs and interface in memory. The resulting ABI contained the planned methods and events, including inherited ERC-721 transfers. |
| Lifecycle and accounting review | Traced the 20 mUSDC reserve through a 12 mUSDC payout, resale with 8 mUSDC, and expiry refund. Checked the rules for cancellation, other device reserves, fallback timing, and a claim still pending at expiry. |
| `npm.cmd exec --offline -- hardhat test` | All six existing MockUSDC tests passed. WarrantyVault behavior is still at the design stage. |

The design uses a seven-day fallback delay. A timely pending claim survives expiry and retains its reserve until an assigned arbiter decides it. Approval changes apply to future assignments and registrations. A cancelled registration refunds the full reserve and archives the original commitment, while the registration fee remains with the treasury. The seller's `maxFee` protects the signed registration from a later fee increase.

Chunk 3 used the existing dependencies and changed the two project documentation files. Git is now initialized on `main` with `origin/main` as its upstream.

## Chunk 4 registration verification

| Check | Result |
| --- | --- |
| `npm.cmd exec --offline -- hardhat compile` | Passed. Compiled WarrantyVault and its imports with Solidity `0.8.24` and the Paris EVM target. |
| `npm.cmd exec --offline -- hardhat test` | All 19 tests passed, including 13 WarrantyVault registration tests and six existing MockUSDC tests. |
| Inspect the artifact with `ethers.Interface` | Passed. Checked the registration input tuple, passport read outputs, `DeviceRegistered` event, and ERC-721 owner read. |

The registration tests confirmed that a 22 mUSDC payment locks 20 mUSDC for the device, sends 2 mUSDC to the treasury, and mints token ID `1` to the seller. A second passport can carry its own reserve. Invalid approvals, duplicate commitments, and a fee above the seller's `maxFee` are rejected. Insufficient token balance or allowance rolls back the funding, commitment index, passport, and seller statistics. A seller can correct the allowance and retry the same registration.

Chunk 4 used the existing OpenZeppelin and Hardhat dependencies. The suite deployed WarrantyVault in Hardhat's in-process test network. The standalone WarrantyVault deployment address is pending Chunk 9.

## Chunk 5 lifecycle verification

| Check | Result |
| --- | --- |
| `npm.cmd exec --offline -- hardhat compile` | Passed. Recompiled `WarrantyVault.sol` with Solidity `0.8.24` and the Paris EVM target. |
| `npm.cmd exec --offline -- hardhat test --network hardhat` | All 31 tests passed, including 12 lifecycle tests, 13 registration tests, and six MockUSDC tests. |

The lifecycle tests activated a passport 40 days after registration and verified that the buyer still received the full 90-day warranty. They checked standard and safe transfer locks before activation, rollback when the buyer contract cannot receive the NFT, and preservation of all device data across resale. At the expiry timestamp, coverage reads as expired and the passport remains transferable.

Cancelling an unsold registration refunded its 20 mUSDC reserve, left the 2 mUSDC fee with the treasury, burned the NFT, and preserved the archived commitment. The tests verified that another device's reserve stays backed and that removing a seller's approval preserves their authority over existing unsold registrations. Chunk 5 used the existing dependencies and tested on Hardhat's in-process network.

## Chunk 6 claim and arbitration verification

| Check | Result |
| --- | --- |
| `npm.cmd exec --offline -- hardhat compile` | Passed. Recompiled `WarrantyVault.sol` with Solidity `0.8.24` and the Paris EVM target. |
| `npm.cmd exec --offline -- hardhat test --network hardhat` | All 50 tests passed, including 19 new claim and arbitration tests. |

The original Chunk 6 payout test used a 15 mUSDC request against a 20 mUSDC reserve. The assigned primary approved 12 mUSDC, which went directly to the claimant. The passport's remaining reserve, vault balance, and seller's locked reserve each reflected the remaining 8 mUSDC. The resale buyer inherited that coverage and the original expiry. Separate tests verified that a rejection preserves coverage, a paid claim cannot be settled twice, and another device's reserve stays fully backed. The diagnosis revision below supersedes the original claim inputs.

The tests verified owner-only filing, one pending claim per device, the transfer lock, payout limits, and arbiter authorization. The fallback was blocked one second before eligibility and could decide at exactly seven days. A timely claim stayed pending after expiry and could still be settled by the primary a year later. Chunk 6 used the existing dependencies and tested on Hardhat's in-process network.

## Chunk 7 expiry, refund, and history verification

| Check | Result |
| --- | --- |
| `npm.cmd exec --offline -- hardhat compile` | Passed. Recompiled `WarrantyVault.sol` with Solidity `0.8.24` and the Paris EVM target. |
| `npm.cmd exec --offline -- hardhat test --network hardhat` | All 61 tests passed, including 11 new expiry, refund, and repair history tests. |
| Compile the documented interface and compare it with the contract ABI | Passed. Checked all 34 documented functions, 13 events, and the constructor, including the inherited ERC-721 entries. |

The lifecycle test funded 20 mUSDC, paid 12 mUSDC to the claimant, recorded the repair, and transferred the passport to a second buyer. At expiry the original seller withdrew the remaining 8 mUSDC. The buyer retained the passport and its claim and repair history. Seller statistics recorded 20 mUSDC funded, 12 paid to the claimant, 8 returned, and zero locked. Refunding one device left a separate 30 mUSDC reserve fully backed.

`block.timestamp` is the chain's block time in seconds since the Unix epoch. Hardhat tests set the next block time to check that withdrawal fails one second before expiry and succeeds at the exact deadline when the reserve is positive and no claim is pending. Other tests checked the original seller restriction, prevention of a repeat refund, and the pending-claim lock after expiry. Service tests verified both assigned arbiters can append records, recorded hashes and timestamps remain readable, and the current owner cannot authenticate their own repair. Chunk 7 used the existing dependencies and Hardhat's in-process network.

## Chunk 8 comprehensive contract verification

`npm.cmd exec --offline -- hardhat compile --force` rebuilt all 27 Solidity sources with Solidity `0.8.24` and the Paris target. `npm.cmd exec --offline -- hardhat test --network hardhat` passed all 68 tests using the existing dependencies.

| Test group | Passing | Requirements verified |
| --- | --- | --- |
| MockUSDC | 6 | Token metadata and units, test faucet, transfers, approved spending, and insufficient balance or allowance. |
| Registration and permissions | 13 | Admin and seller permissions, approved distinct arbiters, full reserve deposits and separate fees, duplicate commitments, invalid registration data, fee caps, public passport reads, and incomplete funding rollback. |
| Activation, resale, and cancellation | 12 | First-sale start and expiry, original seller authorization, one-time activation, safe delivery and rollback, pre-activation transfer lock, resale with the original dates and reserve, and unsold cancellation with refund and archived commitment. |
| Claims and arbitration | 19 | Current-owner filing, expiry and pending-claim limits, authorized primary and delayed fallback, payout limits, one-time decisions, rejection, transfer lock, post-claim resale, and settlement of timely claims after expiry. |
| Expiry refunds and repair records | 11 | Exact expiry boundary, original seller restriction, pending-claim withdrawal lock, one-time refunds, independent device reserves, seller totals, and append-only history from assigned arbiters. |
| Reserve isolation and failed transfers | 7 | Duplicate registration across sellers, simultaneous claims with separate reserves and seller ledgers, direct transfers outside coverage, and rollback of failed fee, payout, cancellation, and expiry refund transfers. |

`blockchain/contracts/test/TransferRejectingMockUSDC.sol` is a test fixture that can return `false` from an ERC-20 transfer. `blockchain/test/WarrantyVault.accounting.test.js` uses it to verify `SafeERC20` reverts on failure, preserving the relevant balances, allowances, NFT ownership, claim status, and seller totals. Retrying each operation after transfers resume succeeds. The fixture directory was created with PowerShell after the patch tool could not create it. Compilation and all test groups passed.

The tracked working files and reachable Git history passed a check for PEM private keys and populated private-key assignments. Private environment files and compiler artifacts are excluded by `.gitignore`. Test fixtures use fictional device commitments and document hashes.

## Chunk 9 local deployment and test account setup

| Contract | Local address | Deployment block |
| --- | --- | ---: |
| MockUSDC | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | 6 |
| WarrantyVault | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` | 7 |

The two contracts are live on `localhost`, chain ID `31337`, at `http://127.0.0.1:8545`. The manifest identifies both deployment transactions and all seven public account addresses. The frontend export has the same addresses and the compiled ABIs. The seller holds 1,000 mUSDC, the primary and fallback arbiters are approved, and the registration fee is 2 mUSDC. All seven roles have local test ETH. The treasury and both buyers start with zero mUSDC on this deployment.

| Check | Result |
| --- | --- |
| `npm.cmd exec --offline -- hardhat compile` and `npm.cmd exec --offline -- hardhat test --no-compile --network hardhat` | Compilation artifacts were current and all 68 tests passed. |
| Run `scripts/deploy.js` and `scripts/seed.js` with `--network localhost` | Both contracts deployed, the seller was funded, and all expected roles were configured. |
| Run both scripts with `--network hardhat` and try seeding without a manifest | The scripts rejected the wrong network and seeding required a current manifest. |
| Repeat deployment and seeding on the running node | The manifest and ABI export matched byte for byte, and the chain remained at block 11. |
| Compare the manifest and frontend export to the local RPC and Hardhat artifacts | Deployment receipts, runtime code hashes, ABI contents, fees, role approvals, and balances matched. Calls using the frontend export read both contracts successfully. |

Chunk 9 used the existing dependencies. [Local wallet setup](ARCHITECTURE.md#connect-metamask-to-the-local-node) explains how to configure MetaMask and import only a Hardhat development account.

## Chunk 10 frontend initialization

The landing page runs at `http://127.0.0.1:3000`. It explains funded coverage and includes a passport ID form, buyer and seller sections, a wallet entry dialog, and links to all four dashboards. The example passport is labeled as a sample. The contract deployment bundle is in `frontend/contracts/31337.json`.

| Frontend package | Version | Purpose |
| --- | --- | --- |
| Next.js | `16.4.6` | App Router, dev server, and production build. |
| React and React DOM | `19.3.1` | UI components and browser rendering. |
| TypeScript | `5.9.3` | Static type checks. |
| Tailwind CSS and its PostCSS plugin | `4.3.5` | Utilities and shared design tokens. |
| PostCSS | `8.5.34` | CSS processing for Tailwind. |
| Lucide React | `1.82.0` | Interface icons. |
| Fontsource Variable Manrope | `5.3.0` | Locally bundled typography. |

The frontend lockfile pins Node, React, and React DOM type declarations. npm reported zero dependency findings on the frontend install.

| Check | Result |
| --- | --- |
| `npm.cmd run typecheck` | Passed. |
| `npm.cmd run build` | Passed for the landing page, four dashboard entry pages, and public verification route. |
| `npm.cmd run dev -- --port 3000` | Served the local landing page and routes. |
| Chromium at 1440 px and 390 px | Confirmed the layout fit, the image loaded, and the wallet dialog, dashboard navigation, mobile menu, and lookup form worked. Verified rejection of invalid and out-of-range passport IDs. |

### Landing image prompt

Built-in ImageGen created `frontend/public/images/refurbished-phone.webp`, encoded as a 70 KB WebP.

```text
Use case: product-mockup. Asset type: editorial photograph for the right side of WarrantyVault's hero. Premium, photorealistic studio shot of one unbranded graphite refurbished smartphone, rear three-quarter view with a restrained dual camera module, leaning diagonally against a low piece of textured charcoal stone. Landscape 3:2 framing, handset on the center-right with the full silhouette visible and unobstructed, dark negative space around it. Deep pine-gray backdrop (#111c18), subdued emerald rim light and neutral silver reflections on precision-machined edges, tactile graphite and stone. Quiet, credible fintech art direction with realistic optical depth. No text, logos, screens, interface cards, hands, floating objects, currency imagery, or watermarks.
```

## Chunk 11 wallet and blockchain integration

The frontend now uses `ethers@6.17.0` with the local addresses and ABIs in `frontend/contracts/31337.json`. The wallet dialog shows the live registration fee and funded reserves from Hardhat Local. Connected accounts on chain `31337` can check their mUSDC balance and mint test tokens. Network and account change events refresh the active session. The transaction hook checks the receipt using the local RPC and exposes its status, hash, and block.

| Check | Result |
| --- | --- |
| `npm.cmd run typecheck` and `npm.cmd run build` | Passed. npm reported zero dependency findings during the ethers install. |
| Browser without an injected wallet at 390 px | Read the actual fee and reserves from the local node and displayed the wallet setup guidance. |
| Browser with a local EIP-1193 test wallet | Verified connection, user rejection, wrong-network handling, an unknown network error, account switching, balance refresh, and disconnect. |
| Faucet transaction and receipt | Minted exactly 1,000 mUSDC to a development account. The wallet switched away during confirmation and the app verified the receipt from the local node. Block `12`, transaction `0xffb4578f0c14460397b8f2efcbfc5d4861e0a8e8793ce8f455179f9ae071a41c`. |

The browser tests used an injected wallet backed by Hardhat. The MetaMask extension setup and manual faucet workflow are documented in [wallet and contract access](ARCHITECTURE.md#wallet-and-contract-access). The first combined source edit timed out in permission review. Smaller edits applied successfully.

## Chunk 12 seller dashboard

Open `http://127.0.0.1:3000/seller` with the seeded seller wallet on Hardhat Local. The registration form shows the repair reserve, current fee, and total funding cost. It accepts a precomputed device commitment or generates a random demo commitment. The browser calculates SHA-256 hashes of the inspection file and warranty terms. Registration writes those hashes to the contract along with the commitment and coverage details. The connected wallet approves the funding total when needed and signs the registration.

The passport list and seller statistics read live contract data. Sellers can start the warranty and transfer a funded passport to the buyer, cancel an unsold registration, or withdraw an expired reserve once any pending claim is resolved. Transaction progress, errors, block numbers, and hashes appear beside the action.

| Check | Result |
| --- | --- |
| `npm.cmd run typecheck` and `npm.cmd run build` | Passed. The production build includes `/seller` and the existing public and stakeholder routes. No dependencies were added. |
| Chromium at 1440 px, 390 px, and 320 px | Verified the dashboard layout, disconnected state, network switching, arbiter choices, and funding quote. |
| Browser registration against isolated Hardhat | Verified the document hashes, two 20 mUSDC reserves, and 2 mUSDC fee per passport. A duplicate was blocked before signing. Retrying a declined registration reused the confirmed token allowance. |
| Browser passport actions against isolated Hardhat | Activated one warranty and verified buyer ownership, cancelled the second passport, and confirmed a pending claim blocked withdrawal after expiry. After resolution, withdrawal returned the remaining reserve. Seller statistics showed 2 registrations, 1 activation, 1 cancellation, 40 mUSDC returned, and 0 mUSDC locked. |
| `npm.cmd exec --offline -- hardhat test --no-compile` | All 68 contract tests passed. |

The browser tests used an injected test wallet and a separate Hardhat node. The seeded local demo remains available at its existing RPC address. Secure evidence storage and server-side device commitments are scheduled for Chunk 16.

## Chunk 13 public passport verification

The public `/verify` route looks up a passport by ID on Hardhat Local. It shows the device, seller, holder, reserve, warranty dates, and coverage status. Claim and repair histories show amounts, decisions, timestamps, and document hashes. The QR code and copy button share the verification URL. The page explains that eligible claims are capped by the remaining reserve and decided by an assigned arbiter.

| Check | Result |
| --- | --- |
| TypeScript and Next.js production build | Passed. Added `qrcode.react@4.2.0` for rendering verification QR codes. npm reported zero frontend dependency findings. |
| Chromium without a wallet and isolated Hardhat RPC | Verified funded, active, exhausted, expired, and cancelled coverage, a pending claim, a paid claim, repair history, and the wallet holder. |
| Lookup and sharing | Verified ID validation, missing passports, QR rendering, and copying the exact verification URL. Checked layouts at 1440 px, 390 px, and 320 px. |
| Seller browser regression | Passed registration, activation, cancellation, claim lock, and expired-reserve withdrawal after the shared passport reads changed. |

## Chunk 14 owner dashboard

The `/owner` dashboard was introduced to list the connected wallet's passports, coverage, and claim and repair histories. It supports transfers of activated passports when no claim is pending. The tests below describe the original claim form. The diagnosis revision replaced its claim inputs.

| Check | Result |
| --- | --- |
| TypeScript and Next.js production build | Passed. No dependencies were added. |
| Claim submission and history | Browser test filed a 7.5 mUSDC claim and verified the evidence hash and pending status. A 5 mUSDC payout left 15 mUSDC in reserve. The owner saw the decision and repair history. |
| Ownership and resale | Verified that a pending claim blocked the transfer both in the UI and on-chain. After resolution, the NFT transfer preserved the duration, original dates, 15 mUSDC reserve, claim history, and repair record. The new holder saw the same passport. |
| Wallet and layouts | Verified that account changes update the passport list. Checked expiry, the pre-activation transfer lock, and responsive layouts at 1440 px, 390 px, and 320 px. |

The tests ran against an isolated Hardhat node. Evidence stays with the person who selected it until the supporting document workflow is built in Chunk 16.

## Chunk 15 arbiter and admin dashboards

The `/arbiter` dashboard was introduced to show assigned passports, pending claims, and the remaining reserve. It verifies local copies of supporting documents against the on-chain hashes and displays the fallback eligibility time from the contract. The diagnosis revision below updates the approval input. The dashboard also supports rejection with a hashed reason and recording completed repairs.

The `/admin` dashboard shows locked reserves, treasury balance, registration and claim counts, and current seller and arbiter approvals. The contract owner can approve or disable accounts for future registrations and assignments and set the registration fee.

| Check | Result |
| --- | --- |
| TypeScript and production build | Passed. The build includes dedicated `/admin` and `/arbiter` routes. No dependencies were added. |
| Arbiter browser workflow | Verified matching evidence and terms, a mismatch, an excessive payout check, a 5 mUSDC payout, a new repair record, and rejection with a reason hash. The two reserves held 35 mUSDC after the payout. |
| Admin browser workflow | Verified seller approval and disablement, arbiter disablement and reapproval, fees of 0 and 3.25 mUSDC, and on-chain statistics. Checked both dashboards at desktop and mobile widths. |
| Contract permissions | Verified on the isolated node that an unauthorized wallet could not change roles, set fees, settle claims, or record service. The fallback arbiter was blocked before seven days and could act after the deadline on an existing assignment despite revocation for future assignments. All 68 contract tests passed. |

Chunk 16 adds secure upload, private storage and access control, and server-side device commitments. The current evidence review uses files the arbiter already has from the buyer or seller.

## Chunk 16 off-chain evidence management

The seller, owner, and arbiter dashboards save inspection files, warranty terms, claim evidence, and repair documents to private local storage. Uploads accept PDF, PNG, JPEG, WebP, and UTF-8 text up to 5 MiB per file. Registration and claims send the verified SHA-256 hashes to the contract. Wallet sign-in and the current on-chain assignment control each retrieval. Claim evidence follows the original claimant and assigned arbiters after resale. The current owner can read warranty and repair documents.

Approved sellers can enter a fictional IMEI in the registration form. The server normalizes it and generates a deterministic HMAC-SHA256 commitment. The default private directory is `frontend/.warrantyvault-private/` and its `imei.key` keeps commitments stable across restarts. [Private storage and access rules](ARCHITECTURE.md#private-evidence-storage)

| Check | Result |
| --- | --- |
| TypeScript, production build, and file tracing | Passed. Evidence endpoints are dynamic and the build traces exclude private storage. No dependencies were added. |
| Request and file validation | Verified wallet signature matching, single-use nonces, cross-origin rejection, wallet binding, invalid IMEIs, oversized uploads, and MIME mismatches. |
| Browser and contract integration | Registered with a server-derived commitment, filed a claim, opened its stored evidence as the arbiter, and saved a repair record. Checked that the SHA-256 hashes matched the exact bytes. Verified mobile layouts at 390 px and 320 px. |
| Read permissions and persistence | Rejected anonymous, unrelated seller, admin, and subsequent owner reads of a buyer's private claim. Verified an older document from a local copy, detected altered stored bytes, and confirmed the files and commitment survived a production app restart. |
| Contract tests | All 68 passed. The browser and API workflow used a separate Hardhat node and temporary evidence directory. |

The storage directory and commitment key need to be backed up together. Sessions live in one app process and require a new wallet sign-in after restart. Uploads staged before a cancelled transaction can remain unlinked on disk.

## Chunk 18 complete local end-to-end testing

The original Chunk 18 run passed all 24 workflow steps against the production frontend and an isolated Hardhat chain. Playwright Core `1.62.1` is a development dependency. The fixture starts the local services, connects test wallets in Chrome, and uses a temporary evidence directory. The diagnosis revision below updates the repeatable test. [Local test setup and rerun commands](ARCHITECTURE.md#local-end-to-end-test)

| Phase | Verified result |
| --- | --- |
| Authorization and funding | The admin approved one seller and both arbiters through the dashboard. The seller minted 1,000 mUSDC through the wallet menu. |
| Registration and verification | The seller registered an iPhone with a 20 mUSDC repair reserve, and the treasury received the separate 2 mUSDC fee. A duplicate IMEI failed. The public interface showed the funded passport and its QR code without wallet sign-in. |
| Sale and claim | The seller started the 90-day warranty and transferred the passport to Buyer A. The contract rejected early withdrawal. Buyer A filed a 12 mUSDC claim, and the contract rejected transfer while the claim was pending. |
| Payout and repair | The assigned arbiter opened the stored evidence, paid Buyer A exactly 12 mUSDC, and recorded the completed repair. The vault and passport each showed 8 mUSDC remaining. |
| Resale | Buyer B inherited the original dates, 8 mUSDC reserve, and repair history. The contract rejected a claim from Buyer A after resale. Buyer B could retrieve the repair file. |
| Expiry | The fixture advanced to the original expiry. The seller withdrew 8 mUSDC and the vault held zero. The public page still showed the approved claim and repair record. |

Final balances were 986 mUSDC for the seller, 12 for Buyer A, 0 for Buyer B, 2 for the treasury, and 0 for the vault. Each amount was read directly from MockUSDC. The contract also reported zero remaining reserves, 12 paid to claimants, and 8 returned to the seller.

All 68 Hardhat contract tests passed. The first compile attempt needed write access to its existing generated cache and passed when rerun with that access. The first browser run found two matching repair labels. Scoping the assertion to the history panel resolved it and the full workflow passed.

## Diagnosis-based claim revision after Chunk 18

Buyers file a fault category, a description, and evidence. The assigned human arbiter determines warranty coverage and records an eligible repair cost for an approval. The contract pays the recorded claimant the lesser of that cost and the device's remaining reserve. Private claim details use schema version 1 in `claim-details.sqlite`. The contract stores commitments to the private data and records the eligible cost and actual payout separately. [Claim lifecycle and security rules](ARCHITECTURE.md#claims-arbitration-and-service-history)

| Check | Verified result |
| --- | --- |
| Hardhat contract suite | All 69 tests passed. Covered below-reserve, equal-reserve, and above-reserve diagnoses, transfer and withdrawal locks, expiry rules, arbiter eligibility, reserve isolation, and failed-transfer rollback. |
| TypeScript and production build | Passed. The exported diagnosis ABI matched the compiled artifact in the browser fixture. |
| Isolated browser lifecycle | A 12 mUSDC diagnosis paid 12 and left 8 for the expiry refund. A second diagnosis of 30 paid the entire 20 mUSDC reserve. |
| Private claim data | Verified input validation, repeatable staging, anonymous and resale-buyer access denial, original claimant access after resale, and rejection of altered SQLite details. |

The isolated tests used a separate chain and deployment bundle. The existing local vault and its passports remain available through their original coordinates. Using the revised claim flow on the live demo requires deploying the new contract and pairing the app with its ABI. Fuji deployment remains pending. [Deployment and ABI workflow](ARCHITECTURE.md#deploy-and-seed-the-local-node)

## Chunk 19 Avalanche Fuji deployment preparation

The deploy and seed scripts support `localhost` and `fuji`, with separate deployment manifests and frontend bundles. Fuji checks the chain before sending transactions and requires the selected admin signer, a positive Test AVAX balance, and write enablement for the approved command. A verified partial Fuji deployment can reuse its MockUSDC contract on retry. The browser uses the selected chain's public RPC. The Fuji profile displays an undeployed message until the deployment bundle has contract addresses.

Seven new, distinct Fuji role wallets were generated. Their private keys use Windows user-bound encryption outside the repository. `blockchain/.env` contains the public role addresses and an empty signing-key field. The Fuji admin address is `0x2B5ECFf9Ed752385691eF0D223683513A541728d`. The read-only check reported `0.0` Test AVAX for all roles. No additional packages were installed. [Fuji wallet and deployment configuration](ARCHITECTURE.md#prepare-avalanche-fuji)

| Check | Verified result |
| --- | --- |
| Official Fuji RPC | Live preflight read chain ID `43113`, the current block, and all seven gas balances without a signer. [Avalanche network reference](https://build.avax.network/docs/primary-network) |
| Wallet custody and Git | Each protected key derives its recorded role address. Git ignores `blockchain/.env` and the frontend's local environment file. Only the example configuration is tracked. |
| Local and Fuji script rehearsal | Both configurations deployed and seeded on isolated Hardhat chains, exported matching ABIs, and reused existing contracts on repeat runs. The Fuji rehearsal blocked writes by default and resumed after an interrupted vault deployment. |
| Contracts and browser | All 69 contract tests passed. TypeScript and the full isolated local browser lifecycle passed. The isolated Fuji preview showed the undeployed message and sent zero blockchain RPC requests. |

The first wallet preparation check hit a PowerShell file-creation error. The corrected run verified all seven protected wallets. Fuji contract addresses and transaction links will be recorded during Chunk 20.

## Chunk 20 Avalanche Fuji deployment

The user funded the dedicated Fuji admin with `0.4` Test AVAX. The official Fuji RPC rate-limited the first preflight, and the verified PublicNode endpoint handled deployment and seeding on chain `43113`. Hardhat wrote the public deployment manifest and the matching frontend ABIs. The seller and both arbiters are approved, the seller has `1,000` mUSDC, and the seller, both buyers, and both arbiters each received `0.01` Test AVAX for gas. The admin balance after setup was approximately `0.3498` Test AVAX.

| Contract | Verified address | Deployment receipt |
| --- | --- | --- |
| MockUSDC | [`0x3d692520BF1B151E0fc862323F5F52416662d738`](https://build.avax.network/explorer/fuji/c-chain/address/0x3d692520BF1B151E0fc862323F5F52416662d738) | [Block 61768401](https://build.avax.network/explorer/fuji/c-chain/tx/0xf236dc029964e527c71855efae08a9b28730b93a191df62c1dfbb71584308786) |
| WarrantyVault | [`0xBCc749DcEf9b69ea87FCCD3c864E682B24B7fb4e`](https://build.avax.network/explorer/fuji/c-chain/address/0xBCc749DcEf9b69ea87FCCD3c864E682B24B7fb4e) | [Block 61768404](https://build.avax.network/explorer/fuji/c-chain/tx/0xf2fc06bdb6c16600a34525a609cab9dd2a6553aa1bb9a23d428ae760ea4677e0) |

| Check | Verified result |
| --- | --- |
| Compilation and automated tests | Both contract artifacts are current and all 69 Hardhat tests passed. |
| Public deployment and source verification | Both creation receipts succeeded. Avalanche Builder Hub reported an exact runtime bytecode match for both contracts. |
| On-chain configuration | Confirmed the bytecode hashes, vault owner, treasury, payment token, 2 mUSDC registration fee, seller and arbiter approvals, and 1,000 mUSDC seller balance. |
| Wallet and frontend | MetaMask switched to Fuji `43113`. The Fuji frontend built against `frontend/contracts/43113.json`. The official RPC returned contract state but rejected the admin dashboard's log queries. The build pinned to PublicNode passed the Chrome checks for both wallet-free passport lookup and the seeded admin dashboard. |

C-Chain contract addresses, block numbers, and ABIs are saved in `blockchain/deployments/43113.json` and `frontend/contracts/43113.json`. A separate local preview of the Fuji frontend runs at `http://127.0.0.1:3002`. [Fuji deployment reference](ARCHITECTURE.md#deployed-fuji-contracts)

## Chunk 21 Fuji end-to-end verification

The Fuji browser run used `43113`, the verified deployed bytecode, and the already funded seller, buyer, and primary arbiter wallets. It registered one fictional device with a `20` mUSDC reserve and a `2` mUSDC fee, started the 90-day warranty, filed and reviewed a private claim, paid `12` mUSDC to the buyer, and transferred the passport to the second buyer with `8` mUSDC and the original expiry. The arbiter also entered a `30` mUSDC cost in the form and verified the `20` mUSDC capped preview before submitting the single `12` mUSDC decision. The public lookup showed the approval and payout without exposing private claim details. [Local Fuji Passport #1](http://127.0.0.1:3002/verify?passport=1)

| Fuji transaction | Confirmed block |
| --- | --- |
| [Approve seller funding allowance](https://build.avax.network/explorer/fuji/c-chain/tx/0x17a9a583e845a398bbb95f6f3e32d886821f059c714e92da7556cbd44876b38f) | 61769118 |
| [Register Passport #1 and fund the reserve](https://build.avax.network/explorer/fuji/c-chain/tx/0x871b17b5742b9387b2d3f29a07c5959d7ac68fcb331b9d0dbf135cacee5e4571) | 61769124 |
| [Start warranty](https://build.avax.network/explorer/fuji/c-chain/tx/0xbdf8ee167497423add0b1425930b6577b2e52f1a911970caf64bb4536ad36031) | 61769198 |
| [File Claim #1](https://build.avax.network/explorer/fuji/c-chain/tx/0xa0913c450b7ccb210e7b9268cec38943f4904d0fefb7f358baf6c5e67f2e5dd7) | 61769209 |
| [Record diagnosis and pay the claimant](https://build.avax.network/explorer/fuji/c-chain/tx/0xee75b49888163444adb7c90c29c682e692dcfbc99d34bec1c80b630e6e1316d0) | 61769222 |
| [Resell the passport](https://build.avax.network/explorer/fuji/c-chain/tx/0x16ab8384c1c0197bdc12661ef4120de4649b02196afc9c7df62e01978886e6d9) | 61769231 |

The six receipts total `1,366,381` gas and `0.00000000021862096` Test AVAX. The admin balance was unchanged at `0.349799906495649075` Test AVAX, above the requested `0.25` minimum. Each public explorer link returned HTTP 200. A browser locator initially selected a receipt link from a closed dialog. The run resumed from the confirmed registration and verified the visible links for activation, claim filing, approval, and resale. The wallet-free lookup displayed its read-block link. The isolated local browser regression also passed, including warranty expiry and the above-reserve approval case.

## Chunk 22 UI polish and submission preparation

- The landing page leads with passport lookup and links to the real Fuji demo passport. The public record gives the remaining reserve, diagnosis, payout, and explorer references a clear place in the layout. The dashboard headers, mobile forms, wallet prompts, and empty and loading states use a shared design.
- The browser keeps a submitted transaction hash if confirmation cannot be retrieved, so the user can check the transaction before retrying. The app distinguishes a rejected wallet action, insufficient gas, and an RPC connection problem.
- A production build and TypeScript check passed. Chrome verified landing, public lookup, and all four role dashboards at 320, 390, 768, and 1440 pixels against live Fuji state with read-only wallets. The 69 Hardhat tests and the isolated local browser regression also passed, including payout capping, claim evidence access, resale, and expiry.
- Chunk 22 used read-only Fuji calls and spent zero Test AVAX. The admin still held `0.349799906495649075` Test AVAX and Passport #1 still held `8` mUSDC. The credential scan found no matching secrets in tracked changes or reachable Git history, and environment files, private SQLite data, and the IMEI key stayed outside Git.
- The walkthrough uses the existing verified Fuji receipts. It includes a local replay for showing the human arbiter making a decision. [Setup and security](../README.md) · [Demo walkthrough](DEMO.md) · [Project description and business model](SUBMISSION.md)

## Supabase claim database migration

- Added server-side Postgres claim storage and a transactional importer for SQLite schema version 1. The existing local browser workflow still uses SQLite.
- Verified all four existing Fuji claim commitments and imported copies into an isolated PostgreSQL-compatible database. Checked repeat imports, conflict rollback, concurrent duplicate submissions, and long multibyte descriptions. TypeScript and the local end-to-end browser test passed.
- Applied the private claim table migration through Supabase MCP and imported the four Fuji records. Verified the stored details, salts, and hashes, checked that row-level security is active, and confirmed that public API roles have no access to the schema or table.
- Verified a hosted read of existing claim details from the Vercel deployment using the assigned Fuji arbiter wallet. [Migration instructions](../README.md#move-claim-details-to-supabase)

## Supabase private evidence and wallet sign-in

- Added signed evidence uploads and downloads through Supabase Storage, with on-chain authorization and SHA-256 checks. Added Postgres wallet challenges and sessions with one-time challenge consumption. Applied both wallet tables to Supabase and verified row-level security and public role access.
- Verified a 4.75 MiB direct upload, matching on-chain hashes, authorized downloads, and rejection of corrupted files in an isolated browser test using a Supabase Storage mock. The local warranty lifecycle and TypeScript checks passed.
- Imported all 12 existing Fuji evidence files into the private `warrantyvault-evidenc` bucket with its 5 MiB limit. The importer read back exact copies. A live signed download returned matching bytes, the unsigned request was denied, and the signed upload preflight succeeded from the production app origin. The updated frontend still needs its Vercel deployment. [Hosted setup](../README.md#host-private-documents-and-wallet-sign-in)

## Known limitations

- npm reported 21 dependency findings on install, including 7 high, 4 moderate, and 10 low. The lockfile retains the approved versions. The report includes OpenZeppelin's `Bytes` utility and packages brought in by Hardhat and ethers. Review advisories and compatible patched versions before using the toolchain for Fuji deployment.
- The local node stores deployments in memory. A node reset clears local state and requires redeployment and seeding. An unresolved claim stays pending until an eligible arbiter decides it, even after warranty expiry. Expiry was exercised locally with the test clock.
- The dashboards and public verification default to Hardhat Local. Select `fuji` at frontend build time to use the deployed testnet bundle. A QR code opens the app origin that generated it, so that origin must be reachable from the scanning device.

## Demo entry

The judging walkthrough starts with a wallet-free lookup of Passport #1. [Local Fuji preview](http://127.0.0.1:3002/) · [Demo walkthrough](DEMO.md)
