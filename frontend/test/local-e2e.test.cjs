const assert = require("node:assert/strict");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const test = require("node:test");
const { parseUnits, sha256, toUtf8Bytes } = require("ethers");
const { startLocalFixture } = require("./support/local-fixture.cjs");

const units = (amount) => parseUnits(amount, 6);
const exact = (scope, text) => scope.getByText(text, { exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const region = (scope, name) => scope.getByRole("region", { name, exact: true });
const passportCard = (page, id = 1) => page.getByRole("article", { name: `Passport #${id}`, exact: true });
const revertedWith = (name) => (error) => error.revert?.name === name;
const detailsPath = "/api/evidence?kind=claim&passport=1&claim=1&view=details";

test("resolves diagnosis-based claims through a funded warranty's lifecycle", { timeout: 300_000 }, async (t) => {
  const { accounts, token, vault, provider, openPage, pageErrors, evidenceDir } = await startLocalFixture(t);
  const { admin, seller, buyerA, primary, fallback, buyerB, treasury } = accounts;
  const vaultAddress = await vault.getAddress();
  const passportId = 1n;
  const deposit = units("20");
  const fee = units("2");
  const payout = units("12");
  const remainder = units("8");
  const duration = 90n * 86_400n;
  const inspection = Buffer.from("Fictional refurbished iPhone inspection for the WarrantyVault local demo.");
  const evidence = Buffer.from("Fictional evidence documents a device that powers off during use.");
  const description = "The phone powers off when unplugged, even when fully charged.";
  const repair = Buffer.from("Fictional repair completed. Replacement part and diagnostic test passed.");
  const terms = "Repair coverage for the documented fault for 90 days after activation.";
  const decision = "The assigned repair shop verified coverage and approved 12 mUSDC.";

  assert.equal(await vault.approvedSellers(seller.address), false);
  assert.equal(await vault.approvedArbiters(primary.address), false);
  assert.equal(await vault.approvedArbiters(fallback.address), false);
  assert.equal(await token.totalSupply(), 0n);
  const adminPage = await openPage("/admin", admin, "Connect admin wallet");
  await exact(region(adminPage, "Admin wallet"), "Contract owner").waitFor();
  for (const [role, account] of [["seller", seller], ["arbiter", primary], ["arbiter", fallback]]) {
    const section = region(adminPage, role === "seller" ? "Seller approvals" : "Arbiter approvals");
    await section.getByLabel("Wallet address", { exact: true }).fill(account.address);
    await button(section, `Save ${role} approval`).click();
    const row = section.getByRole("listitem").filter({ hasText: account.address });
    await exact(row, "Approved").waitFor();
  }
  assert.equal(await vault.approvedSellers(seller.address), true);
  assert.equal(await vault.approvedArbiters(primary.address), true);
  assert.equal(await vault.approvedArbiters(fallback.address), true);

  const sellerPage = await openPage("/seller", seller, "Connect seller wallet");
  await exact(sellerPage, "Approved seller").waitFor();
  await button(sellerPage, "Wallet details").click();
  const wallet = sellerPage.getByRole("dialog");
  await button(wallet, "Mint 1,000 mUSDC").click();
  await exact(wallet, "Transaction confirmed").waitFor();
  assert.equal(await token.balanceOf(seller.address), units("1000"));
  await button(wallet, "Close wallet dialog").click();
  t.diagnostic("The admin approved the seller and both arbiters. The wallet faucet funded the seller with 1,000 mUSDC.");

  async function fillRegistration(imei) {
    await sellerPage.getByLabel("Device model").fill("iPhone 13");
    await sellerPage.getByLabel("Condition grade").selectOption("2");
    await sellerPage.getByLabel("Device IMEI", { exact: true }).fill(imei);
    await sellerPage.getByLabel("Inspection document", { exact: true }).setInputFiles({
      name: "inspection.txt", mimeType: "text/plain", buffer: inspection,
    });
    await sellerPage.getByLabel("Warranty terms", { exact: true }).fill(terms);
    await sellerPage.getByLabel("Repair reserve (mUSDC)", { exact: true }).fill("20");
    await sellerPage.getByLabel("Warranty duration (days)", { exact: true }).fill("90");
    await sellerPage.getByLabel("Primary arbiter").selectOption(primary.address);
    await sellerPage.getByLabel("Fallback arbiter").selectOption(fallback.address);
  }

  await fillRegistration("11122-23334 44555");
  await button(sellerPage, "Register device").click();
  const sellerCard = passportCard(sellerPage);
  await exact(sellerCard, "Funded").waitFor();
  const [registered, initialHolder, initialCoverage] = await vault.getPassport(passportId);
  assert.equal(initialHolder, seller.address);
  assert.equal(initialCoverage, 0n);
  assert.equal(registered.model, "iPhone 13");
  assert.equal(registered.initialReserve, deposit);
  assert.equal(registered.reserveRemaining, deposit);
  assert.equal(registered.warrantyDurationSeconds, duration);
  assert.equal(registered.activatedAt, 0n);
  assert.equal(registered.inspectionHash, sha256(inspection));
  assert.equal(registered.termsHash, sha256(toUtf8Bytes(terms)));
  assert.equal(await token.balanceOf(vaultAddress), deposit);
  assert.equal(await vault.totalReserved(), deposit);
  assert.equal(await token.balanceOf(treasury.address), fee);
  assert.equal(await token.balanceOf(seller.address), units("978"));

  const submitted = () => sellerPage.evaluate(() => window.warrantyVaultTest.submittedTransactions);
  const previousSubmissions = await submitted();
  await fillRegistration("111222333444555");
  await button(sellerPage, "Register device").click();
  await exact(region(sellerPage, "Seller transaction status"), "That device commitment is already assigned to passport #1.").waitFor();
  assert.equal(await submitted(), previousSubmissions);
  await assert.rejects(vault.connect(seller).registerDevice.staticCall({
    imeiCommitment: registered.imeiCommitment, model: registered.model, grade: registered.grade,
    inspectionHash: registered.inspectionHash, termsHash: registered.termsHash,
    warrantyDurationSeconds: duration, reserve: deposit,
    primaryArbiter: primary.address, fallbackArbiter: fallback.address, maxFee: fee,
  }), revertedWith("DuplicateCommitment"));
  assert.equal(await vault.totalReserved(), deposit);
  assert.equal(await token.balanceOf(treasury.address), fee);

  const publicPage = await openPage("/verify");
  assert.equal(await publicPage.evaluate(() => typeof window.ethereum), "undefined");
  await publicPage.getByRole("textbox", { name: "Passport ID", exact: true }).fill(passportId.toString());
  await button(publicPage, "Check passport").click();
  const publicCard = passportCard(publicPage);
  await publicCard.getByRole("heading", { name: "iPhone 13", exact: true }).waitFor();
  await exact(publicCard, "Funded").waitFor();
  await exact(publicCard.locator(".record-facts"), "20.0 mUSDC").first().waitFor();
  await publicCard.getByRole("img", { name: "QR code for passport #1", exact: true }).waitFor();
  t.diagnostic("Registration locked 20 mUSDC and paid the separate 2 mUSDC fee. The duplicate failed and public verification worked without a wallet.");

  await sellerCard.getByLabel("Buyer wallet", { exact: true }).fill(buyerA.address);
  await button(sellerCard, "Start warranty").click();
  await exact(sellerCard, "Active").waitFor();
  const [activated, firstBuyer, activeStatus] = await vault.getPassport(passportId);
  assert.equal(firstBuyer, buyerA.address);
  assert.equal(activeStatus, 1n);
  assert.equal(activated.expiresAt - activated.activatedAt, duration);
  assert.equal(await button(sellerCard, "Withdraw unused reserve").count(), 0);
  await assert.rejects(vault.connect(seller).withdrawReserve.staticCall(passportId), revertedWith("WarrantyNotExpired"));
  assert.equal(await token.balanceOf(vaultAddress), deposit);

  const buyerPage = await openPage("/owner", buyerA, "Connect buyer wallet");
  const buyerCard = passportCard(buyerPage);
  await exact(buyerCard, "90 days").waitFor();
  assert.equal(await exact(buyerCard, "New claims require the diagnosis-enabled vault.").count(), 0);
  assert.equal(await buyerCard.getByLabel(/requested amount|compensation/i).count(), 0);
  await buyerCard.getByLabel("Fault category", { exact: true }).selectOption("battery");
  await buyerCard.getByLabel("Problem description", { exact: true }).fill(description);
  await buyerCard.getByLabel("Claim evidence", { exact: true }).setInputFiles({
    name: "claim.txt", mimeType: "text/plain", buffer: evidence,
  });
  await button(buyerCard, "Submit claim").click();
  await exact(buyerCard, "Pending claim").waitFor();
  const [claim] = await vault.getClaims(passportId);
  assert.equal(claim.claimant, buyerA.address);
  assert.equal(claim.eligibleRepairCost, 0n);
  assert.equal(claim.approvedAmount, 0n);
  assert.match(claim.detailsHash, /^0x[0-9a-f]{64}$/);
  assert.equal(claim.evidenceHash, sha256(evidence));
  assert.equal(claim.status, 1n);
  assert.equal(await token.balanceOf(buyerA.address), 0n);
  assert.equal(await button(buyerCard, "Transfer passport").count(), 0);
  await assert.rejects(vault.connect(buyerA)["safeTransferFrom(address,address,uint256)"].staticCall(
    buyerA.address, buyerB.address, passportId,
  ), revertedWith("PassportTransferLocked"));
  assert.equal(await vault.ownerOf(passportId), buyerA.address);
  t.diagnostic("Buyer A filed evidence and fault details with no compensation amount. The contract rejected early withdrawal and a transfer during the pending claim.");

  const arbiterPage = await openPage("/arbiter", primary, "Connect arbiter wallet");
  const arbiterCard = passportCard(arbiterPage);
  await exact(arbiterCard, "Pending claim #1").waitFor();
  assert.equal((await publicPage.request.get(detailsPath)).status(), 401);
  await button(arbiterCard, "Review claim details").click();
  await exact(arbiterCard, "Battery").waitFor();
  await exact(arbiterCard, description).waitFor();
  await exact(arbiterCard, "Review supporting documents").click();
  await arbiterCard.getByLabel("Document type", { exact: true }).selectOption("claim-1");
  await button(arbiterCard, "Open stored document").click();
  await exact(arbiterCard.locator("pre"), evidence.toString()).waitFor();
  await arbiterCard.getByLabel("Eligible repair cost (mUSDC)", { exact: true }).fill("12");
  await exact(arbiterCard, "Estimated payout 12.0 mUSDC").waitFor();
  await arbiterCard.getByLabel("Decision notes", { exact: true }).fill(decision);
  await button(arbiterCard, "Approve claim").click();
  const arbiterTransaction = region(arbiterCard, "Transaction status");
  await exact(arbiterTransaction, "Transaction confirmed").waitFor();
  const approved = await vault.getClaim(claim.id);
  assert.equal(approved.status, 2n);
  assert.equal(approved.eligibleRepairCost, payout);
  assert.equal(approved.approvedAmount, payout);
  assert.equal(approved.decisionHash, sha256(toUtf8Bytes(decision)));
  assert.equal(approved.resolvedBy, primary.address);
  assert.equal((await vault.getPassport(passportId))[0].reserveRemaining, remainder);
  assert.equal(await token.balanceOf(buyerA.address), payout);
  assert.equal(await token.balanceOf(vaultAddress), remainder);
  assert.equal(await vault.totalReserved(), remainder);

  await exact(arbiterCard, "Add completed repair record").click();
  await arbiterCard.getByLabel("Repair document", { exact: true }).setInputFiles({
    name: "repair.txt", mimeType: "text/plain", buffer: repair,
  });
  await button(arbiterCard, "Record repair").click();
  await exact(arbiterTransaction, "Record repair for passport #1").waitFor();
  await exact(arbiterTransaction, "Transaction confirmed").waitFor();
  const [serviceRecord] = await vault.getHistory(passportId);
  assert.equal(serviceRecord.recordHash, sha256(repair));
  assert.equal(serviceRecord.arbiter, primary.address);
  t.diagnostic("The arbiter reviewed the stored evidence, paid Buyer A exactly 12 mUSDC, and recorded the completed repair. The reserve is 8 mUSDC.");

  await button(buyerPage, "Refresh").click();
  await buyerCard.getByLabel("Recipient wallet", { exact: true }).fill(buyerB.address);
  await button(buyerCard, "Transfer passport").click();
  await exact(buyerPage, "This wallet holds no device passports.").waitFor();
  const [resold, secondBuyer, resoldStatus] = await vault.getPassport(passportId);
  assert.equal(secondBuyer, buyerB.address);
  assert.equal(resoldStatus, 1n);
  assert.equal(resold.reserveRemaining, remainder);
  assert.equal(resold.activatedAt, activated.activatedAt);
  assert.equal(resold.expiresAt, activated.expiresAt);
  assert.equal(resold.warrantyDurationSeconds, duration);
  await assert.rejects(vault.connect(buyerA).fileClaim.staticCall(passportId, sha256(evidence), claim.detailsHash), revertedWith("NotPassportOwner"));

  const nextOwnerPage = await openPage("/owner", buyerB, "Connect buyer wallet");
  const nextOwnerCard = passportCard(nextOwnerPage);
  await exact(nextOwnerCard.locator(".record-facts"), "8.0 mUSDC").waitFor();
  await exact(nextOwnerCard, "Claim and repair history").click();
  await exact(region(nextOwnerCard, "Repair history"), "Repair record #1").waitFor();
  await exact(nextOwnerCard, "Review supporting documents").click();
  assert.equal(await nextOwnerCard.getByRole("option", { name: "Claim #1 evidence", exact: true }).count(), 0);
  await nextOwnerCard.getByLabel("Document type", { exact: true }).selectOption("repair-1");
  await button(nextOwnerCard, "Open stored document").click();
  await exact(nextOwnerCard.locator("pre"), repair.toString()).waitFor();
  const fetchDetails = (page, wallet) => page.request.get(detailsPath, { headers: { "x-warrantyvault-wallet": wallet.address } });
  assert.equal((await fetchDetails(nextOwnerPage, buyerB)).status(), 403);
  const originalClaimantDetails = await fetchDetails(buyerPage, buyerA);
  assert.equal(originalClaimantDetails.status(), 200);
  assert.deepEqual(await originalClaimantDetails.json(), { category: "battery", description });

  const database = new DatabaseSync(join(evidenceDir, "claim-details.sqlite"));
  try {
    const modify = database.prepare("UPDATE claim_details SET description = ? WHERE details_hash = ?");
    assert.equal(modify.run("Modified details", claim.detailsHash).changes, 1);
    assert.equal((await fetchDetails(arbiterPage, primary)).status(), 409);
    modify.run(description, claim.detailsHash);
  } finally {
    database.close();
  }
  t.diagnostic("Buyer B inherited 8 mUSDC and the original warranty dates and repair history. The contract rejected a claim from Buyer A after resale.");

  await provider.send("evm_setNextBlockTimestamp", [Number(activated.expiresAt)]);
  await provider.send("evm_mine", []);
  assert.equal((await vault.getPassport(passportId))[2], 3n);
  await button(sellerPage, "Refresh").click();
  await button(sellerCard, "Withdraw unused reserve").click();
  const sellerTransaction = region(sellerCard, "Seller transaction status");
  await exact(sellerTransaction, "Withdraw reserve for passport #1").waitFor();
  await exact(sellerTransaction, "Transaction confirmed").waitFor();
  const [expired, finalHolder, finalStatus] = await vault.getPassport(passportId);
  assert.equal(finalHolder, buyerB.address);
  assert.equal(finalStatus, 3n);
  assert.equal(expired.expiresAt, activated.expiresAt);
  assert.equal(expired.reserveRemaining, 0n);
  assert.equal(await vault.totalReserved(), 0n);
  assert.equal(await token.balanceOf(vaultAddress), 0n);
  assert.equal(await token.balanceOf(seller.address), units("986"));
  assert.equal(await token.balanceOf(buyerA.address), payout);
  assert.equal(await token.balanceOf(buyerB.address), 0n);
  assert.equal(await token.balanceOf(treasury.address), fee);
  assert.equal(await token.totalSupply(), units("1000"));
  const stats = await vault.sellerStats(seller.address);
  assert.equal(stats.registeredCount, 1n);
  assert.equal(stats.activatedCount, 1n);
  assert.equal(stats.reserveFunded, deposit);
  assert.equal(stats.reserveLocked, 0n);
  assert.equal(stats.paidToClaimants, payout);
  assert.equal(stats.returnedToSeller, remainder);

  await button(publicCard, "Refresh").click();
  await exact(publicCard, "Expired").waitFor();
  const claims = region(publicCard, "Claim history");
  await exact(claims, "Approved").waitFor();
  await exact(claims, "Claim #1").waitFor();
  await exact(claims, "Eligible repair cost").waitFor();
  await exact(claims, "Paid").waitFor();
  assert.equal(await exact(claims, description).count(), 0);
  const repairs = region(publicCard, "Repair history");
  await exact(repairs, "Repair record #1").waitFor();
  await exact(repairs, "Repair details").click();
  await exact(repairs, serviceRecord.recordHash).waitFor();
  assert.equal(await publicCard.getByRole("button", { name: "Open stored document" }).count(), 0);
  t.diagnostic("At expiry the seller recovered 8 mUSDC. Final balances were seller 986, Buyer A 12, Buyer B 0, treasury 2, and vault 0 mUSDC. Public history remained visible.");

  const secondPassport = 2n;
  await (await token.connect(seller).approve(vaultAddress, deposit + fee)).wait();
  await (await vault.connect(seller).registerDevice({
    imeiCommitment: sha256(toUtf8Bytes("second-demo-device")), model: "Second demo device", grade: registered.grade,
    inspectionHash: registered.inspectionHash, termsHash: registered.termsHash, warrantyDurationSeconds: duration,
    reserve: deposit, primaryArbiter: primary.address, fallbackArbiter: fallback.address, maxFee: fee,
  })).wait();
  await (await vault.connect(seller).startWarranty(secondPassport, buyerA.address)).wait();

  const origin = new URL(buyerPage.url()).origin;
  const stage = (category, description, file = evidence) => buyerPage.request.post("/api/evidence?kind=claim&passport=2", {
    headers: { Origin: origin, "x-warrantyvault-wallet": buyerA.address },
    multipart: { category, description, file: { name: "claim.txt", mimeType: "text/plain", buffer: file } },
  });
  assert.equal((await stage("invalid-category", description)).status(), 400);
  assert.equal((await stage("battery", "   ")).status(), 400);
  assert.equal((await stage("battery", "x".repeat(2_001))).status(), 400);
  assert.equal((await stage("battery", description, Buffer.alloc(0))).status(), 400);
  const firstAttempt = await stage("battery", description);
  assert.equal(firstAttempt.status(), 200);
  const staged = await firstAttempt.json();
  const retry = await stage("battery", description);
  assert.equal(retry.status(), 200);
  assert.deepEqual(await retry.json(), staged);

  await button(buyerPage, "Refresh").click();
  const secondBuyerCard = passportCard(buyerPage, secondPassport);
  await secondBuyerCard.getByLabel("Fault category", { exact: true }).selectOption("battery");
  await secondBuyerCard.getByLabel("Problem description", { exact: true }).fill(description);
  await secondBuyerCard.getByLabel("Claim evidence", { exact: true }).setInputFiles({ name: "claim.txt", mimeType: "text/plain", buffer: evidence });
  await button(secondBuyerCard, "Submit claim").click();
  await exact(secondBuyerCard, "Pending claim").waitFor();
  assert.equal((await vault.getClaim(2n)).detailsHash, staged.detailsHash);

  await button(arbiterPage, "Refresh").click();
  const secondArbiterCard = passportCard(arbiterPage, secondPassport);
  await secondArbiterCard.getByLabel("Eligible repair cost (mUSDC)", { exact: true }).fill("30");
  await exact(secondArbiterCard, "Estimated payout 20.0 mUSDC").waitFor();
  await secondArbiterCard.getByLabel("Decision notes", { exact: true }).fill("The covered part costs 30 mUSDC to repair.");
  await button(secondArbiterCard, "Approve claim").click();
  await exact(region(secondArbiterCard, "Transaction status"), "Transaction confirmed").waitFor();
  const capped = await vault.getClaim(2n);
  assert.equal(capped.eligibleRepairCost, units("30"));
  assert.equal(capped.approvedAmount, deposit);
  assert.equal(await token.balanceOf(buyerA.address), payout + deposit);
  assert.equal((await vault.getPassport(secondPassport)).device.reserveRemaining, 0n);
  assert.equal(await vault.totalReserved(), 0n);
  assert.deepEqual(pageErrors, []);
  t.diagnostic("The second diagnosis recorded a 30 mUSDC eligible cost and paid the 20 mUSDC reserve cap. Claim details stayed private and integrity checks detected tampering.");
});
