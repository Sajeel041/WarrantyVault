const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

describe("WarrantyVault accounting and transfer rollback", function () {
  const reserve = ethers.parseUnits("20", 6);
  const fee = ethers.parseUnits("2", 6);
  const payout = ethers.parseUnits("12", 6);
  const evidenceHash = ethers.id("sample-accounting-claim-evidence");
  const detailsHash = ethers.id("sample-accounting-claim-details");
  const decisionHash = ethers.id("sample-accounting-claim-decision");

  let token;
  let vault;
  let vaultAddress;
  let firstSeller;
  let secondSeller;
  let firstBuyer;
  let secondBuyer;
  let primaryArbiter;
  let treasury;
  let registration;

  async function deployVault(tokenContract) {
    let admin;
    let fallbackArbiter;
    [admin, firstSeller, secondSeller, firstBuyer, secondBuyer, primaryArbiter, fallbackArbiter, treasury] =
      await ethers.getSigners();
    token = await ethers.deployContract(tokenContract);
    await token.waitForDeployment();
    vault = await ethers.deployContract("WarrantyVault", [admin.address, await token.getAddress(), treasury.address, fee]);
    await vault.waitForDeployment();
    vaultAddress = await vault.getAddress();

    await (await vault.setSeller(firstSeller.address, true)).wait();
    await (await vault.setSeller(secondSeller.address, true)).wait();
    await (await vault.setArbiter(primaryArbiter.address, true)).wait();
    await (await vault.setArbiter(fallbackArbiter.address, true)).wait();

    registration = {
      imeiCommitment: ethers.id("sample-accounting-device"),
      model: "Test fixture device",
      grade: 2,
      inspectionHash: ethers.id("sample-accounting-inspection"),
      termsHash: ethers.id("sample-accounting-warranty-terms"),
      warrantyDurationSeconds: 90n * 24n * 60n * 60n,
      reserve,
      primaryArbiter: primaryArbiter.address,
      fallbackArbiter: fallbackArbiter.address,
      maxFee: fee,
    };
  }

  async function fundSeller(seller, amount) {
    await (await token.connect(seller).faucet()).wait();
    await (await token.connect(seller).approve(vaultAddress, amount)).wait();
  }

  async function registerFundedDevice(seller, params = registration) {
    await fundSeller(seller, params.reserve + fee);
    await (await vault.connect(seller).registerDevice(params)).wait();
    return vault.tokenOfImei(params.imeiCommitment);
  }

  async function advanceToExpiry(tokenId) {
    const { device } = await vault.getPassport(tokenId);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt)]);
    await ethers.provider.send("evm_mine", []);
  }

  describe("independent reserves", function () {
    beforeEach(async function () {
      await deployVault("MockUSDC");
    });

    it("rejects a duplicate commitment from a different fully funded and approved seller", async function () {
      const tokenId = await registerFundedDevice(firstSeller);
      await fundSeller(secondSeller, reserve + fee);
      const sellerBalance = await token.balanceOf(secondSeller.address);

      await assert.rejects(vault.connect(secondSeller).registerDevice(registration), /DuplicateCommitment/);

      assert.equal(await vault.tokenOfImei(registration.imeiCommitment), tokenId);
      assert.equal(await vault.ownerOf(tokenId), firstSeller.address);
      assert.equal(await token.balanceOf(secondSeller.address), sellerBalance);
      assert.equal(await token.allowance(secondSeller.address, vaultAddress), reserve + fee);
      assert.equal(await token.balanceOf(treasury.address), fee);
      assert.equal(await vault.totalReserved(), reserve);
      assert.equal((await vault.sellerStats(secondSeller.address)).registeredCount, 0n);
    });

    it("keeps simultaneous claims, reserves, and accounting independent across sellers", async function () {
      const firstId = await registerFundedDevice(firstSeller);
      const secondReserve = ethers.parseUnits("30", 6);
      const secondId = await registerFundedDevice(secondSeller, {
        ...registration,
        imeiCommitment: ethers.id("sample-second-accounting-device"),
        reserve: secondReserve,
      });
      await (await vault.connect(firstSeller).startWarranty(firstId, firstBuyer.address)).wait();
      await (await vault.connect(secondSeller).startWarranty(secondId, secondBuyer.address)).wait();
      await (await vault.connect(firstBuyer).fileClaim(firstId, evidenceHash, detailsHash)).wait();
      await (await vault.connect(secondBuyer).fileClaim(secondId, evidenceHash, detailsHash)).wait();
      const firstClaimId = (await vault.getPassport(firstId)).device.pendingClaimId;
      const secondClaimId = (await vault.getPassport(secondId)).device.pendingClaimId;
      assert.notEqual(firstClaimId, 0n);
      assert.notEqual(secondClaimId, 0n);
      assert.notEqual(firstClaimId, secondClaimId);

      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(firstClaimId, payout, decisionHash)).wait();

      const first = (await vault.getPassport(firstId)).device;
      const second = (await vault.getPassport(secondId)).device;
      assert.equal(first.pendingClaimId, 0n);
      assert.equal(first.reserveRemaining, reserve - payout);
      assert.equal(second.pendingClaimId, secondClaimId);
      assert.equal(second.reserveRemaining, secondReserve);
      assert.equal(await token.balanceOf(firstBuyer.address), payout);
      assert.equal(await token.balanceOf(secondBuyer.address), 0n);
      assert.equal(await vault.totalReserved(), first.reserveRemaining + second.reserveRemaining);
      assert.equal(await token.balanceOf(vaultAddress), await vault.totalReserved());

      const firstStats = await vault.sellerStats(firstSeller.address);
      const secondStats = await vault.sellerStats(secondSeller.address);
      assert.equal(firstStats.reserveLocked, reserve - payout);
      assert.equal(firstStats.paidToClaimants, payout);
      assert.equal(secondStats.reserveLocked, secondReserve);
      assert.equal(secondStats.paidToClaimants, 0n);
      await assert.rejects(
        vault.connect(secondBuyer).transferFrom(secondBuyer.address, firstBuyer.address, secondId),
        /PassportTransferLocked/,
      );
    });

    it("keeps direct token transfers outside the device reserve and seller refund", async function () {
      const tokenId = await registerFundedDevice(firstSeller);
      const extraTokens = ethers.parseUnits("5", 6);
      await (await token.connect(firstSeller).transfer(vaultAddress, extraTokens)).wait();
      await (await vault.connect(firstSeller).startWarranty(tokenId, firstBuyer.address)).wait();

      assert.equal(await token.balanceOf(vaultAddress), reserve + extraTokens);
      assert.equal(await vault.totalReserved(), reserve);
      assert.equal((await vault.getPassport(tokenId)).device.reserveRemaining, reserve);
      await advanceToExpiry(tokenId);
      const before = await token.balanceOf(firstSeller.address);
      await (await vault.connect(firstSeller).withdrawReserve(tokenId)).wait();
      assert.equal(await token.balanceOf(firstSeller.address), before + reserve);
      assert.equal(await token.balanceOf(vaultAddress), extraTokens);
      assert.equal(await vault.totalReserved(), 0n);
    });

    it("excludes direct token transfers from the cap on diagnosed compensation", async function () {
      const tokenId = await registerFundedDevice(firstSeller);
      const extraTokens = ethers.parseUnits("5", 6);
      await (await token.connect(firstSeller).transfer(vaultAddress, extraTokens)).wait();
      await (await vault.connect(firstSeller).startWarranty(tokenId, firstBuyer.address)).wait();
      await (await vault.connect(firstBuyer).fileClaim(tokenId, evidenceHash, detailsHash)).wait();
      const { pendingClaimId } = (await vault.getPassport(tokenId)).device;

      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(pendingClaimId, reserve + extraTokens, decisionHash)).wait();

      assert.equal(await token.balanceOf(firstBuyer.address), reserve);
      assert.equal(await token.balanceOf(vaultAddress), extraTokens);
      assert.equal(await vault.totalReserved(), 0n);
    });
  });

  describe("rejected ERC-20 transfers", function () {
    beforeEach(async function () {
      await deployVault("TransferRejectingMockUSDC");
    });

    it("rolls back a deposit, allowance, and registration when the fee transfer fails", async function () {
      await fundSeller(firstSeller, reserve + fee);
      const sellerBalance = await token.balanceOf(firstSeller.address);
      await (await token.setTransfersRejected(true)).wait();

      await assert.rejects(vault.connect(firstSeller).registerDevice(registration), /SafeERC20FailedOperation/);

      assert.equal(await token.balanceOf(firstSeller.address), sellerBalance);
      assert.equal(await token.allowance(firstSeller.address, vaultAddress), reserve + fee);
      assert.equal(await token.balanceOf(vaultAddress), 0n);
      assert.equal(await token.balanceOf(treasury.address), 0n);
      assert.equal(await vault.totalReserved(), 0n);
      assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 0n);
      assert.equal(await vault.balanceOf(firstSeller.address), 0n);
      assert.equal((await vault.sellerStats(firstSeller.address)).registeredCount, 0n);

      await (await token.setTransfersRejected(false)).wait();
      await (await vault.connect(firstSeller).registerDevice(registration)).wait();
      assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 1n);
      assert.equal(await token.balanceOf(treasury.address), fee);
    });

    it("preserves the claim, transfer lock, and reserve when a payout fails", async function () {
      const tokenId = await registerFundedDevice(firstSeller);
      await (await vault.connect(firstSeller).startWarranty(tokenId, firstBuyer.address)).wait();
      await (await vault.connect(firstBuyer).fileClaim(tokenId, evidenceHash, detailsHash)).wait();
      const { pendingClaimId } = (await vault.getPassport(tokenId)).device;
      const before = await vault.getClaim(pendingClaimId);
      await (await token.setTransfersRejected(true)).wait();

      await assert.rejects(
        vault.connect(primaryArbiter).approveDiagnosedClaim(pendingClaimId, reserve + payout, decisionHash),
        /SafeERC20FailedOperation/,
      );

      assert.deepEqual(Array.from(await vault.getClaim(pendingClaimId)), Array.from(before));
      const { device } = await vault.getPassport(tokenId);
      assert.equal(device.pendingClaimId, pendingClaimId);
      assert.equal(device.reserveRemaining, reserve);
      assert.equal(await vault.totalReserved(), reserve);
      assert.equal(await token.balanceOf(vaultAddress), reserve);
      assert.equal(await token.balanceOf(firstBuyer.address), 0n);
      const stats = await vault.sellerStats(firstSeller.address);
      assert.equal(stats.reserveLocked, reserve);
      assert.equal(stats.paidToClaimants, 0n);
      await assert.rejects(
        vault.connect(firstBuyer).transferFrom(firstBuyer.address, secondBuyer.address, tokenId),
        /PassportTransferLocked/,
      );

      await (await token.setTransfersRejected(false)).wait();
      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(pendingClaimId, reserve + payout, decisionHash)).wait();
      assert.equal((await vault.getClaim(pendingClaimId)).eligibleRepairCost, reserve + payout);
      assert.equal(await token.balanceOf(firstBuyer.address), reserve);
      assert.equal(await vault.totalReserved(), 0n);
    });

    it("preserves the unsold NFT and reserve when a cancellation refund fails", async function () {
      const tokenId = await registerFundedDevice(firstSeller);
      const sellerVault = vault.connect(firstSeller);
      const sellerBalance = await token.balanceOf(firstSeller.address);
      await (await token.setTransfersRejected(true)).wait();

      await assert.rejects(sellerVault.cancelRegistration(tokenId), /SafeERC20FailedOperation/);

      const passport = await vault.getPassport(tokenId);
      assert.equal(passport.currentOwner, firstSeller.address);
      assert.equal(passport.coverageStatus, 0n); // Funded
      assert.equal(passport.device.reserveRemaining, reserve);
      assert.equal(await token.balanceOf(firstSeller.address), sellerBalance);
      assert.equal(await token.balanceOf(vaultAddress), reserve);
      assert.equal(await vault.totalReserved(), reserve);
      const stats = await vault.sellerStats(firstSeller.address);
      assert.equal(stats.cancelledCount, 0n);
      assert.equal(stats.reserveLocked, reserve);
      assert.equal(stats.returnedToSeller, 0n);

      await (await token.setTransfersRejected(false)).wait();
      await (await sellerVault.cancelRegistration(tokenId)).wait();
      assert.equal(await token.balanceOf(firstSeller.address), sellerBalance + reserve);
      await assert.rejects(vault.ownerOf(tokenId), /ERC721NonexistentToken/);
    });

    it("preserves the seller's reserve and permits retry when an expiry refund fails", async function () {
      const tokenId = await registerFundedDevice(firstSeller);
      const sellerVault = vault.connect(firstSeller);
      await (await sellerVault.startWarranty(tokenId, firstBuyer.address)).wait();
      await advanceToExpiry(tokenId);
      const sellerBalance = await token.balanceOf(firstSeller.address);
      await (await token.setTransfersRejected(true)).wait();

      await assert.rejects(sellerVault.withdrawReserve(tokenId), /SafeERC20FailedOperation/);

      const passport = await vault.getPassport(tokenId);
      assert.equal(passport.currentOwner, firstBuyer.address);
      assert.equal(passport.coverageStatus, 3n); // Expired
      assert.equal(passport.device.reserveRemaining, reserve);
      assert.equal(await token.balanceOf(firstSeller.address), sellerBalance);
      assert.equal(await token.balanceOf(vaultAddress), reserve);
      assert.equal(await vault.totalReserved(), reserve);
      const stats = await vault.sellerStats(firstSeller.address);
      assert.equal(stats.reserveLocked, reserve);
      assert.equal(stats.returnedToSeller, 0n);

      await (await token.setTransfersRejected(false)).wait();
      await (await sellerVault.withdrawReserve(tokenId)).wait();
      assert.equal(await token.balanceOf(firstSeller.address), sellerBalance + reserve);
      assert.equal(await vault.totalReserved(), 0n);
    });
  });
});
