# WarrantyVault hackathon submission

## Project description

**WarrantyVault gives used and refurbished electronics a transferable warranty with a publicly verifiable repair reserve.**

Buyers of used phones in Pakistan often rely on warranty promises held in paper receipts, chats, or verbal agreements. Coverage can be hard to verify at purchase and hard to prove after resale. WarrantyVault helps refurbishers make the funded amount, eligibility period, and ownership history verifiable from a device passport.

The seller commits a repair reserve when issuing a passport and starts coverage when the device is sold. A buyer can check the passport without a wallet, file a claim while covered, and transfer the passport on resale. An assigned human arbiter reviews the fault against the warranty terms. For an eligible repair, the contract pays the lower of the approved repair cost and the remaining reserve. The next owner receives the remaining coverage and original expiry date.

**Primary track** Real World Assets. **Related tracks** NFTs and Digital Ownership, Payments and Fintech.

## What was verified

The complete browser run used public Avalanche Fuji C-Chain `43113`. One fictional device started with `20 mUSDC`, paid an approved `12 mUSDC` claim, and transferred with `8 mUSDC` left. Anyone can check the underlying six transactions in the explorer. The local automated suite covers additional cases, including early withdrawal, warranty expiry, and capped above-reserve payouts. [Demo steps and receipts](DEMO.md) · [Test record](PROGRESS.md#chunk-21-fuji-end-to-end-verification)

The Next.js app connects to the Solidity contracts, which use OpenZeppelin for the ERC-721 passport and reserve accounting. Its private evidence store uses local files and SQLite, with wallet authentication and integrity checks against on-chain commitments. The public view exposes warranty and claim outcomes. The app server processes raw device identifiers and stores private claim descriptions and uploaded evidence. [Architecture](ARCHITECTURE.md)

## Business model

The initial customer is a professional refurbisher or used-phone dealer that already offers warranties. The shop can show buyers the funded reserve and remaining coverage in a form that also works on resale. The MVP demonstrates a separate per-device issuance fee, currently `2 mUSDC` on Fuji. Dealers retain unused reserve funds after expiry when there is no pending claim.

Potential extensions include a dealer subscription, paid claim administration, or a verification API for marketplaces. The repair reserve belongs to the coverage workflow and stays available for eligible claims. Seller willingness to commit capital, pricing, and operational dispute handling are unvalidated commercial assumptions.

## Suggested pitch sequence

1. **Problem.** Show what a used-phone buyer cannot verify from a typical receipt by itself.
2. **Mechanism.** Trace the reserve and the ERC-721 passport through registration, first sale, claim, and resale.
3. **Proof.** Open Fuji Passport #1 and show the real registration, payout, and transfer receipts.
4. **Adoption.** Explain the distinct issuance fee and what a dealer pilot would need to validate.

**Closing line** “WarrantyVault transforms ordinary warranty promises into financially backed, independently verifiable and transferable protection.”
