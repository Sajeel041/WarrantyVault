# WarrantyVault

## Review the hosted site on Avalanche Fuji

Open [WarrantyVault on Vercel](https://warrantyvault-iota.vercel.app/). Choose **View Passport #1** or enter `1` in the passport lookup. Check the owner, warranty dates, reserve, and approved claim. Public verification works without a wallet. [Open Passport #1 directly](https://warrantyvault-iota.vercel.app/verify?passport=1)

### Connect MetaMask

1. Open the hosted site in a browser with MetaMask. Select **Connect wallet**, authorize an account you control, and choose **Switch to Avalanche Fuji** if prompted.
2. If you need to add the network manually, use **Avalanche Fuji C-Chain**, chain ID `43113`, currency `AVAX`, and RPC `https://api.avax-test.network/ext/bc/C/rpc`. [Official Fuji network settings](https://build.avax.network/docs/primary-network)
3. Get **C-Chain Test AVAX** for each account that will send transactions. The seller can use **Mint 1,000 mUSDC** in the site's wallet menu to fund warranties and pay the registration fee. [Avalanche testnet faucet](https://build.avax.network/console/primary-network/faucet)

### Wallet roles

These public addresses identify the accounts used in the recorded Fuji transactions. To perform an action, select a wallet you control that has the required role.

| Role | Recorded Fuji address | Dashboard |
| --- | --- | --- |
| Admin | `0x2B5ECFf9Ed752385691eF0D223683513A541728d` | [Admin](https://warrantyvault-iota.vercel.app/admin) |
| Seller | `0x288498370006B2391eA7E9f0a814D3E959F5EcaC` | [Seller](https://warrantyvault-iota.vercel.app/seller) |
| First buyer | `0xB7192F18C2E1f113F197024B8Ef228DD7BC4A2Dc` | [Owner](https://warrantyvault-iota.vercel.app/owner) |
| Primary arbiter | `0x9411F8E6D195cF031ecf66082D3c83e5933AFf52` | [Arbiter](https://warrantyvault-iota.vercel.app/arbiter) |
| Fallback arbiter | `0x89B0b71D4A4AF229F83f01491977F8cB41B31C99` | [Arbiter](https://warrantyvault-iota.vercel.app/arbiter) |
| Second buyer | `0x2Ff5210ae0dC096FF83AC88716e16c9f81d2f17b` | [Owner](https://warrantyvault-iota.vercel.app/owner) |

### Test registration and claims

The hosted site is ready for public verification. New registrations, claim submissions, and private evidence review require durable hosted evidence storage and shared wallet sign-in. Use [Hardhat Local](#run-on-hardhat-local) for an independent end-to-end test while the hosted evidence service is pending.

1. **Admin.** Ask the contract owner to approve your seller and two distinct arbiter addresses in **Seller approvals** and **Arbiter approvals**. The buyer can use any wallet they control and receives ownership at activation.
2. **Seller.** Open **Register a device**, use **Generate demo**, and provide a model, condition, fictional inspection file, and warranty terms. Enter a reserve and duration, select the two approved arbiters, and confirm registration. With the same seller account, enter the buyer's public address on the funded passport and click **Start warranty**.
3. **Buyer.** Switch to the buyer account, open the Owner dashboard, and find the new passport. Select a fault category, describe the fault, attach fictional evidence, and click **Submit claim**.
4. **Primary arbiter.** Switch to the assigned arbiter account. Select **Review claim details**, enter the eligible repair cost and decision notes, and click **Approve claim**. Look up the new passport ID to verify the payout and remaining reserve.

Stay on Fuji when you switch accounts. Check the connected address shown in WarrantyVault after each switch. [MetaMask account switching](https://support.metamask.io/managing-my-wallet/accounts-and-addresses/switching-accounts-in-metamask/)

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

### Run locally against Fuji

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

## Move claim details to Supabase

1. Run [the claim table migration](frontend/sql/001_claim_details.sql) in the Supabase SQL Editor. It creates the table in the private `warrantyvault_private` schema.
2. Copy your project's **Transaction pooler** connection string from the Supabase **Connect** panel. Set it as `WARRANTYVAULT_DATABASE_URL` in `frontend/.env.local` for the import. Keep the URL server-side. [Supabase connection settings](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. For an existing Fuji preview, pause claim submissions and import its SQLite file before enabling Postgres writes. From the repository root, verify the source first, then run the import.

   ```powershell
   $claimDb = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'WarrantyVault\fuji-frontend\private-data\claim-details.sqlite'
   npm.cmd --prefix frontend run db:migrate:claims -- "$claimDb" --check
   npm.cmd --prefix frontend run db:migrate:claims -- "$claimDb"
   ```

4. To select Postgres for the deployed API, set `WARRANTYVAULT_DATABASE_URL` as a server-only Vercel variable and redeploy. Follow the storage and sign-in setup below for the full workflow.

With an empty database URL, local development uses SQLite. The importer keeps the original salts and on-chain hashes and skips exact matches when rerun. If your database requires a custom root certificate, set its PEM as `WARRANTYVAULT_DATABASE_CA_CERT`.

## Host private documents and wallet sign-in

1. Apply [the wallet sign-in migration](frontend/sql/002_evidence_auth.sql) to the same Postgres database as the claim table. It creates the private wallet challenge and session tables.
2. In Supabase **Storage**, create a private bucket with a **5 MiB** file size limit. The default name is `warrantyvault-evidence`. Set `WARRANTYVAULT_SUPABASE_BUCKET` to use an existing bucket with a different name. [Supabase bucket settings](https://supabase.com/docs/guides/storage/buckets/fundamentals)
3. In Vercel **Environment Variables**, add `WARRANTYVAULT_SUPABASE_URL` (your project URL), `WARRANTYVAULT_SUPABASE_SECRET_KEY` (**Project Settings → API Keys → Secret keys**), and any required bucket override. Use the same settings in the ignored `frontend/.env.local` when copying existing documents. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)
4. To preserve existing Fuji device identifier commitments, copy the original key into the Vercel secret `WARRANTYVAULT_IMEI_KEY`. This command copies the 32-byte key as 64 hex characters. For a fresh deployment, create a persistent 32-byte random key.

   ```powershell
   $privateDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'WarrantyVault\fuji-frontend\private-data'
   $keyFile = Join-Path $privateDir 'imei.key'
   ([BitConverter]::ToString([IO.File]::ReadAllBytes($keyFile))).Replace('-', '') | Set-Clipboard
   ```

5. To move existing Fuji evidence, verify and import the files before switching the hosted app to the bucket. The importer preserves the original bytes and verifies each stored copy. An import can be rerun.

   ```powershell
   npm.cmd --prefix frontend run db:migrate:evidence -- "$privateDir" --check
   npm.cmd --prefix frontend run db:migrate:evidence -- "$privateDir"
   ```

6. Deploy the updated frontend. With an authorized Fuji wallet, open a stored document from a passport and confirm that the dashboard verifies its hash.

## Tests and security

```powershell
Push-Location .\blockchain
npm.cmd exec -- hardhat compile
npm.cmd exec -- hardhat test --network hardhat
Pop-Location
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run test:e2e
npm.cmd --prefix frontend run test:evidence
```

The contract suite has **69 tests**. The isolated browser suite exercises registration, claims, capped payouts, resale, and expiry refunds. [Test results](docs/PROGRESS.md#chunk-21-fuji-end-to-end-verification)

Seller and arbiter permissions are enforced by the contract. A pending claim blocks transfers and reserve withdrawals. Private documents and raw device identifiers stay off-chain. The app checks wallet ownership and assignment before serving evidence, and verifies the stored documents against their on-chain hashes. [Architecture and security decisions](docs/ARCHITECTURE.md)

The current build is a testnet prototype that uses mock assets and human arbiters. Physical inspection depends on the seller and arbiter. A claim awaiting both arbiters' attention can keep the reserve locked past expiry. Back up private evidence and the commitment key, and commit the example environment files only.
