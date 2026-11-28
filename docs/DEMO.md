# WarrantyVault demonstration guide

## Before presenting

- Start the app in Fuji mode on port `3002` if the preview is down. [README setup instructions](../README.md#view-the-existing-fuji-demo)
- On the presentation computer, confirm Passport #1 shows Avalanche Fuji, the existing owner, an approved claim, and `8 mUSDC` remaining. [Open Passport #1](http://127.0.0.1:3002/verify?passport=1)
- Keep the explorer receipts below ready. They show six successful Fuji transactions from the completed demo. Viewing the existing passport and receipts needs no wallet, Test AVAX, or new transactions.
- For an interactive replay, use Hardhat Local and fictional documents. The browser test can also replay the flow on its own isolated chain. [Local setup](../README.md#run-on-hardhat-local) · [Browser test](../frontend/test/local-e2e.test.cjs)

## Three-minute walkthrough

**Start with the buyer's problem.** A used phone's warranty may be a receipt, a chat message, or a verbal promise. A new buyer needs to know how much coverage exists, when it expires, and whether it transfers with the phone.

1. **Show the funds.** Explain that the fictional refurbisher locked `20 mUSDC` and paid a separate `2 mUSDC` issuance fee. Open Passport #1 in a browser window without a wallet. Point out the initial reserve, warranty dates, and explorer block link. The opening funded state is recorded in the registration transaction. [Seller allowance](https://build.avax.network/explorer/fuji/c-chain/tx/0x17a9a583e845a398bbb95f6f3e32d886821f059c714e92da7556cbd44876b38f) · [Registration receipt](https://build.avax.network/explorer/fuji/c-chain/tx/0x871b17b5742b9387b2d3f29a07c5959d7ac68fcb331b9d0dbf135cacee5e4571)
2. **Start the warranty at sale.** The buyer received the ERC-721 passport, and the 90-day warranty started. The `withdrawReserve.staticCall` check in the isolated browser test confirms an early withdrawal fails with `WarrantyNotExpired`. You can replay that check locally at no Test AVAX cost. [Activation receipt](https://build.avax.network/explorer/fuji/c-chain/tx/0xbdf8ee167497423add0b1425930b6577b2e52f1a911970caf64bb4536ad36031) · [Local browser test](../frontend/test/local-e2e.test.cjs)
3. **File and decide a repair claim.** The buyer submitted a fault category, description, and evidence. The assigned arbiter reviewed those privately and approved a `12 mUSDC` repair cost. The contract paid the claimant `12 mUSDC`, leaving `8 mUSDC`. With a `20 mUSDC` reserve, the verified form preview for a `30 mUSDC` eligible repair was `20 mUSDC`. [Claim filing](https://build.avax.network/explorer/fuji/c-chain/tx/0xa0913c450b7ccb210e7b9268cec38943f4904d0fefb7f358baf6c5e67f2e5dd7) · [Decision and payout](https://build.avax.network/explorer/fuji/c-chain/tx/0xee75b49888163444adb7c90c29c682e692dcfbc99d34bec1c80b630e6e1316d0)
4. **Resell the phone.** Return to Passport #1 and point out the new holder, original expiry, `8 mUSDC` reserve, and recorded claim history. Completed repairs can also be attached by an assigned arbiter. The isolated local browser suite verified adding a repair record and carrying it through resale. [Transfer receipt](https://build.avax.network/explorer/fuji/c-chain/tx/0x16ab8384c1c0197bdc12661ef4120de4649b02196afc9c7df62e01978886e6d9)

**Close with the outcome.** “WarrantyVault transforms ordinary warranty promises into financially backed, independently verifiable and transferable protection.”

## Operator reference

| Role | Route | What to show during a local replay |
| --- | --- | --- |
| Seller | `/seller` | Use a fictional device, attach a sample inspection document, and enter a 90-day term and `20` reserve. Register the device, then activate it for the first buyer. |
| First buyer | `/owner` | File a claim with a battery fault and a fictional evidence file. After the arbiter's decision, transfer to the second buyer. |
| Primary arbiter | `/arbiter` | Review the assigned claim and its private document, enter an eligible repair cost of `12`, and approve the payout. |
| Second buyer | `/owner` | Confirm the current holder, `8 mUSDC` reserve, original expiry, and carried history. |
| Judge | `/verify?passport=1` | Compare the publicly visible amounts and ownership against the Fuji receipts. |

Fuji transaction receipts remain available through the explorer. The localhost URL runs on the presenter’s machine. For a remote judging audience, share the explorer links or a screen share of the running app.
