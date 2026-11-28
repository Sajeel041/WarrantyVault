# WarrantyVault

WarrantyVault gives used and refurbished electronics a transferable device passport with a funded repair reserve. Buyers can independently verify the reserve, warranty dates, current passport holder, and claim history. A seller funds coverage before sale, and assigned human arbiters review claims against the recorded warranty terms.

**Hackathon MVP on Avalanche Fuji C-Chain `43113`.** The verified demo registered a `20 mUSDC` reserve, paid a `12 mUSDC` repair claim, and transferred the passport with `8 mUSDC` of coverage and its original expiry. [Demonstration guide](docs/DEMO.md)

## How it works

1. An approved seller registers a device, funds its reserve, and pays a separate issuance fee. The contract mints an ERC-721 passport.
2. The seller activates coverage when delivering the passport to the first buyer. Anyone can verify the passport by ID or QR code without signing in.
3. The current owner files a claim with a fault category, description, and private evidence. An assigned human arbiter reviews the warranty terms and may approve an eligible repair cost or reject the claim.
4. An approved claim pays the claimant the lower of the eligible repair cost and the remaining reserve. The passport can transfer once the claim is resolved. Its original expiry, history, and remaining reserve travel with it.

| App route | What to open |
| --- | --- |
| `/verify` | Public warranty status, reserve, ownership, and history |
| `/seller` | Fund and activate warranties |
| `/owner` | File claims and transfer a passport |
| `/arbiter` | Review evidence and decide assigned claims |
| `/admin` | Manage approved sellers, arbiters, and the issuance fee |

## Fuji deployment

| Contract | Verified address |
| --- | --- |
| WarrantyVault | [`0xBCc749DcEf9b69ea87FCCD3c864E682B24B7fb4e`](https://build.avax.network/explorer/fuji/c-chain/address/0xBCc749DcEf9b69ea87FCCD3c864E682B24B7fb4e) |
| MockUSDC | [`0x3d692520BF1B151E0fc862323F5F52416662d738`](https://build.avax.network/explorer/fuji/c-chain/address/0x3d692520BF1B151E0fc862323F5F52416662d738) |

Test AVAX pays Fuji transaction fees. MockUSDC (`mUSDC`) funds warranty reserves, pays the registration fee, and settles approved claims. Deployment metadata and ABI are in [the Fuji manifest](blockchain/deployments/43113.json) and [the matching frontend bundle](frontend/contracts/43113.json).

## Run the app

Use Node.js 24, npm, and two PowerShell terminals for local blockchain development. MetaMask or a compatible browser wallet is required for actions that use a wallet. Google Chrome is required for the optional browser test. On macOS or Linux, use `npm` in place of `npm.cmd` and the shell's environment-variable syntax.

From the repository root, install both packages.

```powershell
npm.cmd ci --prefix blockchain
npm.cmd ci --prefix frontend
```

### View the existing Fuji demo

From the repo root, start the frontend in Fuji mode. This uses the already deployed contracts.

```powershell
$env:NEXT_PUBLIC_WARRANTYVAULT_NETWORK = 'fuji'
npm.cmd --prefix frontend run dev -- --port 3002
```

Open [Fuji Passport #1](http://127.0.0.1:3002/verify?passport=1) on the machine running the frontend. The public lookup requires no wallet or Test AVAX. Use a connected wallet on Fuji `43113` with the corresponding role and gas for a new write. [Fuji wallet and deployment setup](docs/ARCHITECTURE.md#prepare-avalanche-fuji)

### Run on Hardhat Local

In the first terminal, start a development chain.

```powershell
Set-Location .\blockchain
npm.cmd exec -- hardhat node --hostname 127.0.0.1 --port 8545
```

In the second terminal, compile, deploy, and seed the local chain. These commands refresh the local deployment manifest and frontend ABI bundle.

```powershell
Set-Location .\blockchain
npm.cmd exec -- hardhat compile
npm.cmd exec -- hardhat run --no-compile scripts/deploy.js --network localhost
npm.cmd exec -- hardhat run --no-compile scripts/seed.js --network localhost
Set-Location ..
$env:NEXT_PUBLIC_WARRANTYVAULT_NETWORK = 'localhost'
npm.cmd --prefix frontend run dev -- --port 3000
```

Open [the local app](http://127.0.0.1:3000). Configure the browser wallet with RPC `http://127.0.0.1:8545`, chain ID `31337`, and currency `ETH`. The seed command prints each role's public address. Use the corresponding Hardhat development accounts exclusively on the local chain.

## Tests and security

```powershell
Push-Location .\blockchain
npm.cmd exec -- hardhat compile
npm.cmd exec -- hardhat test --network hardhat
Pop-Location
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run test:e2e
```

The contract suite has **69 tests**. The isolated browser suite exercises registration, claims, capped payouts, resale, and expiry refunds. A separate Fuji run recorded six successful transactions through the frontend and verified the new owner and remaining reserve. [Test results and transaction receipts](docs/PROGRESS.md#chunk-21-fuji-end-to-end-verification)

Seller and arbiter permissions are enforced by the contract. A pending claim blocks transfers and reserve withdrawals. Private documents and raw device identifiers stay off-chain. The app checks wallet ownership and assignment before serving evidence, and verifies the stored documents against their on-chain hashes. [Architecture and security decisions](docs/ARCHITECTURE.md)

The current build is a testnet prototype that uses mock assets and human arbiters. Physical inspection depends on the seller and arbiter. A claim awaiting both arbiters' attention can keep the reserve locked past expiry. Private evidence uses files and SQLite on the app host. Keep that directory on persistent private storage, and commit the example environment files only. A serverless evidence deployment would require durable file and claim storage and shared wallet sign-in state.

## Submission materials

- [Demo walkthrough and receipt links](docs/DEMO.md)
- [Project description, pitch, and business model](docs/SUBMISSION.md)
- [Architecture, configuration, and limitations](docs/ARCHITECTURE.md)
