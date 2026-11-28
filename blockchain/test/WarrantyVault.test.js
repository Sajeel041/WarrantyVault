const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

describe("WarrantyVault", function () {
  const reserve = ethers.parseUnits("20", 6);
  const initialFee = ethers.parseUnits("2", 6);
  const amountDue = reserve + initialFee;
  const warrantyDurationSeconds = 90n * 24n * 60n * 60n;

  let token;
  let vault;
  let vaultAddress;
  let admin;
  let seller;
  let primaryArbiter;
  let fallbackArbiter;
  let treasury;
  let outsider;
  let buyer;
  let resaleBuyer;
  let registration;

  beforeEach(async function () {
    [admin, seller, primaryArbiter, fallbackArbiter, treasury, outsider, buyer, resaleBuyer] =
      await ethers.getSigners();
    token = await ethers.deployContract("MockUSDC");
    await token.waitForDeployment();
    vault = await ethers.deployContract("WarrantyVault", [
      admin.address,
      await token.getAddress(),
      treasury.address,
      initialFee,
    ]);
    await vault.waitForDeployment();
    vaultAddress = await vault.getAddress();

    await (await vault.setSeller(seller.address, true)).wait();
    await (await vault.setArbiter(primaryArbiter.address, true)).wait();
    await (await vault.setArbiter(fallbackArbiter.address, true)).wait();

    registration = {
      imeiCommitment: ethers.id("fictional-device-one"),
      model: "iPhone 13",
      grade: 2,
      inspectionHash: ethers.id("sample-inspection"),
      termsHash: ethers.id("sample-warranty-terms"),
      warrantyDurationSeconds,
      reserve,
      primaryArbiter: primaryArbiter.address,
      fallbackArbiter: fallbackArbiter.address,
      maxFee: initialFee,
    };
  });

  async function fundSeller(allowance = amountDue) {
    await (await token.connect(seller).faucet()).wait();
    await (await token.connect(seller).approve(vaultAddress, allowance)).wait();
  }

  async function assertNoRegistration() {
    assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 0n);
    assert.equal(await vault.totalReserved(), 0n);
    assert.equal(await token.balanceOf(vaultAddress), 0n);
    assert.equal(await token.balanceOf(treasury.address), 0n);
    assert.equal(await vault.balanceOf(seller.address), 0n);
    assert.equal((await vault.sellerStats(seller.address)).registeredCount, 0n);
  }

  it("funds a reserve, pays the fee separately, and mints a publicly readable passport", async function () {
    await fundSeller();
    const sellerBalance = await token.balanceOf(seller.address);
    const receipt = await (await vault.connect(seller).registerDevice(registration)).wait();
    const event = receipt.logs.find(
      (log) => log.address === vaultAddress && log.fragment?.name === "DeviceRegistered",
    );
    assert.ok(event);
    assert.equal(event.args.tokenId, 1n);
    assert.equal(event.args.seller, seller.address);
    assert.equal(event.args.commitment, registration.imeiCommitment);
    assert.equal(event.args.reserve, reserve);
    assert.equal(event.args.feePaid, initialFee);

    assert.equal(await vault.name(), "WarrantyVault Passport");
    assert.equal(await vault.symbol(), "WVP");
    assert.equal(await vault.ownerOf(1n), seller.address);
    assert.equal(await vault.balanceOf(seller.address), 1n);
    assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 1n);
    assert.equal(await token.balanceOf(seller.address), sellerBalance - amountDue);
    assert.equal(await token.balanceOf(vaultAddress), reserve);
    assert.equal(await token.balanceOf(treasury.address), initialFee);
    assert.equal(await token.allowance(seller.address, vaultAddress), 0n);
    assert.equal(await vault.totalReserved(), reserve);

    const { device, currentOwner, coverageStatus } = await vault.connect(outsider).getPassport(1n);
    const block = await ethers.provider.getBlock(receipt.blockNumber);
    assert.equal(currentOwner, seller.address);
    assert.equal(coverageStatus, 0n); // Funded
    assert.equal(device.state, 1n); // Registered
    assert.equal(device.imeiCommitment, registration.imeiCommitment);
    assert.equal(device.model, registration.model);
    assert.equal(device.grade, BigInt(registration.grade));
    assert.equal(device.inspectionHash, registration.inspectionHash);
    assert.equal(device.termsHash, registration.termsHash);
    assert.equal(device.seller, seller.address);
    assert.equal(device.primaryArbiter, primaryArbiter.address);
    assert.equal(device.fallbackArbiter, fallbackArbiter.address);
    assert.equal(device.registeredAt, BigInt(block.timestamp));
    assert.equal(device.warrantyDurationSeconds, warrantyDurationSeconds);
    assert.equal(device.activatedAt, 0n);
    assert.equal(device.expiresAt, 0n);
    assert.equal(device.initialReserve, reserve);
    assert.equal(device.reserveRemaining, reserve);
    assert.equal(device.pendingClaimId, 0n);

    const stats = await vault.sellerStats(seller.address);
    assert.equal(stats.registeredCount, 1n);
    assert.equal(stats.reserveFunded, reserve);
    assert.equal(stats.reserveLocked, reserve);
  });

  it("keeps reserves distinct across registrations and totals them in the vault", async function () {
    const secondReserve = ethers.parseUnits("30", 6);
    const secondRegistration = {
      ...registration,
      imeiCommitment: ethers.id("fictional-device-two"),
      reserve: secondReserve,
    };
    await fundSeller(amountDue + secondReserve + initialFee);
    await (await vault.connect(seller).registerDevice(registration)).wait();
    await (await vault.connect(seller).registerDevice(secondRegistration)).wait();

    assert.equal((await vault.getPassport(1n)).device.reserveRemaining, reserve);
    assert.equal((await vault.getPassport(2n)).device.reserveRemaining, secondReserve);
    assert.equal(await vault.tokenOfImei(secondRegistration.imeiCommitment), 2n);
    assert.equal(await vault.totalReserved(), reserve + secondReserve);
    assert.equal(await token.balanceOf(vaultAddress), reserve + secondReserve);
    assert.equal(await token.balanceOf(treasury.address), 2n * initialFee);

    const stats = await vault.sellerStats(seller.address);
    assert.equal(stats.registeredCount, 2n);
    assert.equal(stats.reserveFunded, reserve + secondReserve);
    assert.equal(stats.reserveLocked, reserve + secondReserve);
  });

  it("limits approvals and fee changes to the admin", async function () {
    const otherVault = vault.connect(outsider);
    await assert.rejects(otherVault.setSeller(outsider.address, true), /OwnableUnauthorizedAccount/);
    await assert.rejects(otherVault.setArbiter(outsider.address, true), /OwnableUnauthorizedAccount/);
    await assert.rejects(otherVault.setFee(0n), /OwnableUnauthorizedAccount/);

    assert.equal(await vault.approvedSellers(seller.address), true);
    assert.equal(await vault.approvedArbiters(primaryArbiter.address), true);
    assert.equal(await vault.approvedSellers(outsider.address), false);
    assert.equal(await vault.approvedArbiters(outsider.address), false);
    assert.equal(await vault.fee(), initialFee);
  });

  it("rejects a funded seller whose approval was revoked", async function () {
    await fundSeller();
    await (await vault.setSeller(seller.address, false)).wait();

    await assert.rejects(vault.connect(seller).registerDevice(registration), /SellerNotApproved/);
    await assertNoRegistration();
  });

  it("rejects an unapproved arbiter assignment", async function () {
    await fundSeller();
    await (await vault.setArbiter(fallbackArbiter.address, false)).wait();

    await assert.rejects(vault.connect(seller).registerDevice(registration), /ArbiterNotApproved/);
    await assertNoRegistration();
  });

  it("requires two distinct arbiters other than the seller", async function () {
    await fundSeller();
    await (await vault.setArbiter(seller.address, true)).wait();
    const registrationBySeller = vault.connect(seller);

    await assert.rejects(
      registrationBySeller.registerDevice({ ...registration, fallbackArbiter: primaryArbiter.address }),
      /InvalidArbiterPair/,
    );
    await assert.rejects(
      registrationBySeller.registerDevice({ ...registration, fallbackArbiter: seller.address }),
      /InvalidArbiterPair/,
    );
    await assertNoRegistration();
  });

  it("rejects a duplicate commitment without charging for a second passport", async function () {
    await fundSeller(2n * amountDue);
    await (await vault.connect(seller).registerDevice(registration)).wait();
    const sellerBalance = await token.balanceOf(seller.address);

    await assert.rejects(vault.connect(seller).registerDevice(registration), /DuplicateCommitment/);
    assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 1n);
    assert.equal(await vault.balanceOf(seller.address), 1n);
    assert.equal(await vault.totalReserved(), reserve);
    assert.equal(await token.balanceOf(treasury.address), initialFee);
    assert.equal(await token.balanceOf(seller.address), sellerBalance);
  });

  it("rolls back when the seller's token balance is insufficient", async function () {
    await (await token.connect(seller).approve(vaultAddress, amountDue)).wait();

    await assert.rejects(vault.connect(seller).registerDevice(registration), /ERC20InsufficientBalance/);
    await assertNoRegistration();
    assert.equal(await token.allowance(seller.address, vaultAddress), amountDue);
  });

  it("rolls back an allowance that covers the reserve but not the fee and permits retry", async function () {
    await fundSeller(reserve);

    await assert.rejects(vault.connect(seller).registerDevice(registration), /ERC20InsufficientAllowance/);
    await assertNoRegistration();
    assert.equal(await token.allowance(seller.address, vaultAddress), reserve);

    await (await token.connect(seller).approve(vaultAddress, amountDue)).wait();
    await (await vault.connect(seller).registerDevice(registration)).wait();
    assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 1n);
  });

  it("rejects a fee increase above the seller's quoted maximum", async function () {
    const updatedFee = ethers.parseUnits("3", 6);
    await fundSeller(reserve + updatedFee);
    await (await vault.setFee(updatedFee)).wait();

    await assert.rejects(vault.connect(seller).registerDevice(registration), /FeeAboveLimit/);
    await assertNoRegistration();
    assert.equal(await token.allowance(seller.address, vaultAddress), reserve + updatedFee);
  });

  it("accepts a zero-fee registration with the full reserve funded", async function () {
    await fundSeller(reserve);
    await (await vault.setFee(0n)).wait();
    await (await vault.connect(seller).registerDevice({ ...registration, maxFee: 0n })).wait();

    assert.equal(await token.balanceOf(vaultAddress), reserve);
    assert.equal(await token.balanceOf(treasury.address), 0n);
    assert.equal(await vault.totalReserved(), reserve);
  });

  it("rejects empty device commitments and zero reserves", async function () {
    await fundSeller();
    const registrationBySeller = vault.connect(seller);

    await assert.rejects(
      registrationBySeller.registerDevice({ ...registration, imeiCommitment: ethers.ZeroHash }),
      /InvalidDeviceDetails/,
    );
    await assert.rejects(
      registrationBySeller.registerDevice({ ...registration, reserve: 0n }),
      /InvalidDeviceDetails/,
    );
    await assertNoRegistration();
  });

  it("returns no matching ID for an unknown commitment and rejects an unknown passport", async function () {
    assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 0n);
    await assert.rejects(vault.getPassport(1n), /PassportNotFound/);
  });

  describe("registered passport lifecycle", function () {
    beforeEach(async function () {
      await fundSeller();
      await (await vault.connect(seller).registerDevice(registration)).wait();
    });

    it("starts the full warranty at the first sale and safely delivers the passport", async function () {
      const { device: registered } = await vault.getPassport(1n);
      const saleTime = registered.registeredAt + 40n * 24n * 60n * 60n;
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(saleTime)]);

      const receipt = await (await vault.connect(seller).startWarranty(1n, buyer.address)).wait();
      const event = receipt.logs.find(
        (log) => log.address === vaultAddress && log.fragment?.name === "WarrantyActivated",
      );
      assert.ok(event);
      assert.equal(event.args.tokenId, 1n);
      assert.equal(event.args.buyer, buyer.address);
      assert.equal(event.args.activatedAt, saleTime);
      assert.equal(event.args.expiresAt, saleTime + warrantyDurationSeconds);

      const { device, currentOwner, coverageStatus } = await vault.getPassport(1n);
      assert.equal(currentOwner, buyer.address);
      assert.equal(await vault.ownerOf(1n), buyer.address);
      assert.equal(await vault.balanceOf(seller.address), 0n);
      assert.equal(await vault.balanceOf(buyer.address), 1n);
      assert.equal(device.seller, seller.address);
      assert.equal(device.state, 2n); // Activated
      assert.equal(coverageStatus, 1n); // Active
      assert.equal(device.registeredAt, registered.registeredAt);
      assert.equal(device.activatedAt, saleTime);
      assert.equal(device.expiresAt, saleTime + warrantyDurationSeconds);
      assert.equal(device.reserveRemaining, reserve);
      assert.equal(await token.balanceOf(vaultAddress), reserve);
      assert.equal(await token.balanceOf(treasury.address), initialFee);
      assert.equal((await vault.sellerStats(seller.address)).activatedCount, 1n);
    });

    it("requires the original seller to activate even when an operator has approval", async function () {
      await (await vault.connect(seller).approve(outsider.address, 1n)).wait();
      await assert.rejects(vault.connect(outsider).startWarranty(1n, buyer.address), /NotRegistrationSeller/);

      const passport = await vault.getPassport(1n);
      assert.equal(passport.currentOwner, seller.address);
      assert.equal(passport.device.activatedAt, 0n);
    });

    it("rejects the zero address and the seller as the first buyer", async function () {
      const sellerVault = vault.connect(seller);
      await assert.rejects(sellerVault.startWarranty(1n, ethers.ZeroAddress), /InvalidBuyer/);
      await assert.rejects(sellerVault.startWarranty(1n, seller.address), /InvalidBuyer/);
      assert.equal((await vault.getPassport(1n)).coverageStatus, 0n); // Funded
    });

    it("rolls back activation if a contract buyer cannot receive the passport", async function () {
      await assert.rejects(
        vault.connect(seller).startWarranty(1n, await token.getAddress()),
        /ERC721InvalidReceiver/,
      );

      const { device, currentOwner, coverageStatus } = await vault.getPassport(1n);
      assert.equal(currentOwner, seller.address);
      assert.equal(coverageStatus, 0n); // Funded
      assert.equal(device.activatedAt, 0n);
      assert.equal(device.expiresAt, 0n);
      assert.equal(device.reserveRemaining, reserve);
      assert.equal((await vault.sellerStats(seller.address)).activatedCount, 0n);
    });

    it("blocks standard, safe, and approved-operator transfers before activation", async function () {
      const sellerVault = vault.connect(seller);
      await (await sellerVault.setApprovalForAll(outsider.address, true)).wait();
      const operatorVault = vault.connect(outsider);

      await assert.rejects(sellerVault.transferFrom(seller.address, buyer.address, 1n), /PassportTransferLocked/);
      await assert.rejects(
        sellerVault["safeTransferFrom(address,address,uint256)"](seller.address, buyer.address, 1n),
        /PassportTransferLocked/,
      );
      await assert.rejects(operatorVault.transferFrom(seller.address, buyer.address, 1n), /PassportTransferLocked/);
      await assert.rejects(
        operatorVault["safeTransferFrom(address,address,uint256,bytes)"](seller.address, buyer.address, 1n, "0x"),
        /PassportTransferLocked/,
      );
      assert.equal(await vault.ownerOf(1n), seller.address);
    });

    it("rejects a second activation and cancellation after the first sale", async function () {
      const sellerVault = vault.connect(seller);
      await (await sellerVault.startWarranty(1n, buyer.address)).wait();
      const activated = await vault.getPassport(1n);

      await assert.rejects(sellerVault.startWarranty(1n, resaleBuyer.address), /DeviceNotRegistered/);
      await assert.rejects(sellerVault.cancelRegistration(1n), /DeviceNotRegistered/);
      assert.deepEqual(Array.from((await vault.getPassport(1n)).device), Array.from(activated.device));
      assert.equal(await vault.ownerOf(1n), buyer.address);
      assert.equal(await vault.totalReserved(), reserve);
    });

    it("preserves the device, warranty dates, and reserve on an authorized resale", async function () {
      await (await vault.connect(seller).startWarranty(1n, buyer.address)).wait();
      const before = await vault.getPassport(1n);
      const operatorVault = vault.connect(outsider);

      await assert.rejects(
        operatorVault.transferFrom(buyer.address, resaleBuyer.address, 1n),
        /ERC721InsufficientApproval/,
      );
      await (await vault.connect(buyer).approve(outsider.address, 1n)).wait();
      await (
        await operatorVault["safeTransferFrom(address,address,uint256)"](buyer.address, resaleBuyer.address, 1n)
      ).wait();

      const after = await vault.getPassport(1n);
      assert.equal(after.currentOwner, resaleBuyer.address);
      assert.equal(after.coverageStatus, before.coverageStatus);
      assert.deepEqual(Array.from(after.device), Array.from(before.device));
      assert.equal(await vault.getApproved(1n), ethers.ZeroAddress);
      assert.equal(await vault.totalReserved(), reserve);
      assert.equal(await token.balanceOf(treasury.address), initialFee);
      assert.equal((await vault.sellerStats(seller.address)).activatedCount, 1n);
    });

    it("marks coverage expired at its deadline and keeps the passport transferable", async function () {
      await (await vault.connect(seller).startWarranty(1n, buyer.address)).wait();
      const { device } = await vault.getPassport(1n);
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt - 1n)]);
      await ethers.provider.send("evm_mine", []);
      assert.equal((await vault.getPassport(1n)).coverageStatus, 1n); // Active

      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt)]);
      await (await vault.connect(buyer).transferFrom(buyer.address, resaleBuyer.address, 1n)).wait();
      const after = await vault.getPassport(1n);
      assert.equal(after.currentOwner, resaleBuyer.address);
      assert.equal(after.coverageStatus, 3n); // Expired
      assert.deepEqual(Array.from(after.device), Array.from(device));
    });

    it("refunds an unsold reserve, burns the NFT, and archives the original commitment", async function () {
      const sellerVault = vault.connect(seller);
      const balanceBefore = await token.balanceOf(seller.address);
      const receipt = await (await sellerVault.cancelRegistration(1n)).wait();
      const event = receipt.logs.find(
        (log) => log.address === vaultAddress && log.fragment?.name === "RegistrationCancelled",
      );
      assert.ok(event);
      assert.equal(event.args.tokenId, 1n);
      assert.equal(event.args.seller, seller.address);
      assert.equal(event.args.refunded, reserve);
      assert.equal(await token.balanceOf(seller.address), balanceBefore + reserve);
      assert.equal(await token.balanceOf(vaultAddress), 0n);
      assert.equal(await token.balanceOf(treasury.address), initialFee);
      assert.equal(await vault.totalReserved(), 0n);
      assert.equal(await vault.balanceOf(seller.address), 0n);
      await assert.rejects(vault.ownerOf(1n), /ERC721NonexistentToken/);

      const { device, currentOwner, coverageStatus } = await vault.getPassport(1n);
      assert.equal(currentOwner, ethers.ZeroAddress);
      assert.equal(coverageStatus, 4n); // Cancelled
      assert.equal(device.state, 3n); // Cancelled
      assert.equal(device.imeiCommitment, registration.imeiCommitment);
      assert.equal(device.initialReserve, reserve);
      assert.equal(device.reserveRemaining, 0n);
      assert.equal(await vault.tokenOfImei(registration.imeiCommitment), 1n);

      const stats = await vault.sellerStats(seller.address);
      assert.equal(stats.registeredCount, 1n);
      assert.equal(stats.cancelledCount, 1n);
      assert.equal(stats.reserveFunded, reserve);
      assert.equal(stats.reserveLocked, 0n);
      assert.equal(stats.returnedToSeller, reserve);

      await assert.rejects(sellerVault.cancelRegistration(1n), /DeviceNotRegistered/);
      await assert.rejects(sellerVault.startWarranty(1n, buyer.address), /DeviceNotRegistered/);
      await (await token.connect(seller).approve(vaultAddress, amountDue)).wait();
      await assert.rejects(sellerVault.registerDevice(registration), /DuplicateCommitment/);
    });

    it("honors existing registrations after seller approval is revoked and keeps other reserves backed", async function () {
      const secondReserve = ethers.parseUnits("30", 6);
      await fundSeller(secondReserve + initialFee);
      const sellerVault = vault.connect(seller);
      await (
        await sellerVault.registerDevice({
          ...registration,
          imeiCommitment: ethers.id("fictional-device-two"),
          reserve: secondReserve,
        })
      ).wait();
      await (await vault.setSeller(seller.address, false)).wait();

      await (await sellerVault.cancelRegistration(1n)).wait();
      await (await sellerVault.startWarranty(2n, buyer.address)).wait();

      assert.equal(await vault.totalReserved(), secondReserve);
      assert.equal(await token.balanceOf(vaultAddress), secondReserve);
      assert.equal(await vault.ownerOf(2n), buyer.address);
      assert.equal((await vault.getPassport(2n)).device.reserveRemaining, secondReserve);
      assert.equal((await vault.sellerStats(seller.address)).reserveLocked, secondReserve);
    });

    it("rejects cancellation by the admin or an approved NFT operator", async function () {
      await (await vault.connect(seller).approve(outsider.address, 1n)).wait();
      await assert.rejects(vault.cancelRegistration(1n), /NotRegistrationSeller/);
      await assert.rejects(vault.connect(outsider).cancelRegistration(1n), /NotRegistrationSeller/);
      assert.equal(await vault.ownerOf(1n), seller.address);
      assert.equal(await vault.totalReserved(), reserve);
    });

    it("rejects lifecycle calls for an unknown passport", async function () {
      const sellerVault = vault.connect(seller);
      await assert.rejects(sellerVault.startWarranty(2n, buyer.address), /PassportNotFound/);
      await assert.rejects(sellerVault.cancelRegistration(2n), /PassportNotFound/);
    });
  });

  describe("claim filing and arbitration", function () {
    const payout = ethers.parseUnits("12", 6);
    const evidenceHash = ethers.id("sample-claim-evidence");
    const detailsHash = ethers.id("sample-claim-details");
    const decisionHash = ethers.id("sample-approved-claim");
    const reasonHash = ethers.id("sample-rejected-claim");
    const fallbackDelay = 7n * 24n * 60n * 60n;

    beforeEach(async function () {
      await fundSeller();
      await (await vault.connect(seller).registerDevice(registration)).wait();
      await (await vault.connect(seller).startWarranty(1n, buyer.address)).wait();
    });

    async function fileClaim() {
      return (await vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash)).wait();
    }

    it("records and exposes a pending claim without paying out any reserve", async function () {
      assert.equal((await vault.getClaims(1n)).length, 0);
      const receipt = await fileClaim();
      const block = await ethers.provider.getBlock(receipt.blockNumber);
      const event = receipt.logs.find(
        (log) => log.address === vaultAddress && log.fragment?.name === "ClaimFiled",
      );
      assert.ok(event);
      assert.equal(event.args.claimId, 1n);
      assert.equal(event.args.tokenId, 1n);
      assert.equal(event.args.claimant, buyer.address);
      assert.equal(event.args.evidenceHash, evidenceHash);
      assert.equal(event.args.detailsHash, detailsHash);
      assert.equal(event.args.filedAt, BigInt(block.timestamp));

      const claim = await vault.connect(outsider).getClaim(1n);
      assert.equal(claim.id, 1n);
      assert.equal(claim.tokenId, 1n);
      assert.equal(claim.claimant, buyer.address);
      assert.equal(claim.evidenceHash, evidenceHash);
      assert.equal(claim.detailsHash, detailsHash);
      assert.equal(claim.filedAt, BigInt(block.timestamp));
      assert.equal(claim.status, 1n); // Pending
      assert.equal(claim.eligibleRepairCost, 0n);
      assert.equal(claim.approvedAmount, 0n);
      assert.equal(claim.resolvedAt, 0n);

      const history = await vault.connect(outsider).getClaims(1n);
      assert.equal(history.length, 1);
      assert.deepEqual(Array.from(history[0]), Array.from(claim));
      const { device } = await vault.getPassport(1n);
      assert.equal(device.pendingClaimId, 1n);
      assert.equal(device.reserveRemaining, reserve);
      assert.equal(await token.balanceOf(buyer.address), 0n);
      assert.equal(await vault.totalReserved(), reserve);
    });

    it("rejects a claim on an unsold registration", async function () {
      await fundSeller();
      await (
        await vault.connect(seller).registerDevice({ ...registration, imeiCommitment: ethers.id("unsold-device") })
      ).wait();

      await assert.rejects(vault.connect(seller).fileClaim(2n, evidenceHash, detailsHash), /DeviceNotActivated/);
      assert.equal((await vault.getClaims(2n)).length, 0);
    });

    it("requires the current owner even if another wallet can transfer the NFT", async function () {
      await (await vault.connect(buyer).approve(outsider.address, 1n)).wait();
      await assert.rejects(vault.connect(outsider).fileClaim(1n, evidenceHash, detailsHash), /NotPassportOwner/);
      await assert.rejects(vault.connect(seller).fileClaim(1n, evidenceHash, detailsHash), /NotPassportOwner/);
      assert.equal((await vault.getClaims(1n)).length, 0);
    });

    it("rejects a new claim at the exact expiry timestamp", async function () {
      const { device } = await vault.getPassport(1n);
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt)]);
      await assert.rejects(
        vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash, { gasLimit: 500_000n }),
        /WarrantyExpired/,
      );
      assert.equal((await vault.getClaims(1n)).length, 0);
    });

    it("requires both evidence and fault details commitments", async function () {
      const buyerVault = vault.connect(buyer);
      await assert.rejects(buyerVault.fileClaim(1n, ethers.ZeroHash, detailsHash), /InvalidEvidenceHash/);
      await assert.rejects(buyerVault.fileClaim(1n, evidenceHash, ethers.ZeroHash), /InvalidClaimDetailsHash/);
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 0n);
    });

    it("allows only one pending claim per passport", async function () {
      await fileClaim();
      await assert.rejects(vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash), /ClaimAlreadyPending/);
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 1n);
      assert.equal((await vault.getClaims(1n)).length, 1);
    });

    it("locks standard and safe transfers by both the owner and approved operators during a claim", async function () {
      const buyerVault = vault.connect(buyer);
      const operatorVault = vault.connect(outsider);
      await (await buyerVault.setApprovalForAll(outsider.address, true)).wait();
      await fileClaim();

      await assert.rejects(buyerVault.transferFrom(buyer.address, resaleBuyer.address, 1n), /PassportTransferLocked/);
      await assert.rejects(
        buyerVault["safeTransferFrom(address,address,uint256)"](buyer.address, resaleBuyer.address, 1n),
        /PassportTransferLocked/,
      );
      await assert.rejects(
        operatorVault.transferFrom(buyer.address, resaleBuyer.address, 1n),
        /PassportTransferLocked/,
      );
      await assert.rejects(
        operatorVault["safeTransferFrom(address,address,uint256,bytes)"](buyer.address, resaleBuyer.address, 1n, "0x"),
        /PassportTransferLocked/,
      );
      assert.equal(await vault.ownerOf(1n), buyer.address);
    });

    it("pays the claimant from the reserve and passes the remaining coverage to the resale buyer", async function () {
      await fileClaim();
      const sellerBalance = await token.balanceOf(seller.address);
      const receipt = await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, payout, decisionHash)).wait();
      const block = await ethers.provider.getBlock(receipt.blockNumber);
      const event = receipt.logs.find(
        (log) => log.address === vaultAddress && log.fragment?.name === "ClaimResolved",
      );
      assert.ok(event);
      assert.equal(event.args.claimId, 1n);
      assert.equal(event.args.tokenId, 1n);
      assert.equal(event.args.arbiter, primaryArbiter.address);
      assert.equal(event.args.status, 2n); // Approved
      assert.equal(event.args.eligibleRepairCost, payout);
      assert.equal(event.args.approvedAmount, payout);
      assert.equal(event.args.decisionHash, decisionHash);
      assert.equal(event.args.resolvedAt, BigInt(block.timestamp));

      const claim = await vault.getClaim(1n);
      assert.equal(claim.status, 2n); // Approved
      assert.equal(claim.eligibleRepairCost, payout);
      assert.equal(claim.approvedAmount, payout);
      assert.equal(claim.decisionHash, decisionHash);
      assert.equal(claim.resolvedBy, primaryArbiter.address);
      assert.equal(claim.resolvedAt, BigInt(block.timestamp));
      assert.equal(await token.balanceOf(buyer.address), payout);
      assert.equal(await token.balanceOf(seller.address), sellerBalance);
      assert.equal(await token.balanceOf(primaryArbiter.address), 0n);
      assert.equal(await token.balanceOf(treasury.address), initialFee);
      assert.equal(await token.balanceOf(vaultAddress), reserve - payout);
      assert.equal(await vault.totalReserved(), reserve - payout);

      const stats = await vault.sellerStats(seller.address);
      assert.equal(stats.reserveFunded, reserve);
      assert.equal(stats.reserveLocked, reserve - payout);
      assert.equal(stats.paidToClaimants, payout);

      const settled = await vault.getPassport(1n);
      assert.equal(settled.device.reserveRemaining, reserve - payout);
      assert.equal(settled.device.pendingClaimId, 0n);
      await (await vault.connect(buyer).transferFrom(buyer.address, resaleBuyer.address, 1n)).wait();
      const resold = await vault.getPassport(1n);
      assert.equal(resold.currentOwner, resaleBuyer.address);
      assert.deepEqual(Array.from(resold.device), Array.from(settled.device));
      assert.equal((await vault.getClaim(1n)).claimant, buyer.address);

      await assert.rejects(vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash), /NotPassportOwner/);
      await (await vault.connect(resaleBuyer).fileClaim(1n, evidenceHash, detailsHash)).wait();
      assert.equal((await vault.getClaim(2n)).claimant, resaleBuyer.address);
    });

    it("records a rejection, preserves the reserve, and lets the owner file a later claim", async function () {
      await fileClaim();
      await (await vault.connect(primaryArbiter).rejectClaim(1n, reasonHash)).wait();

      const claim = await vault.getClaim(1n);
      assert.equal(claim.status, 3n); // Rejected
      assert.equal(claim.eligibleRepairCost, 0n);
      assert.equal(claim.approvedAmount, 0n);
      assert.equal(claim.decisionHash, reasonHash);
      assert.equal(claim.resolvedBy, primaryArbiter.address);
      assert.ok(claim.resolvedAt > 0n);
      const { device } = await vault.getPassport(1n);
      assert.equal(device.pendingClaimId, 0n);
      assert.equal(device.reserveRemaining, reserve);
      assert.equal(await vault.totalReserved(), reserve);
      assert.equal(await token.balanceOf(buyer.address), 0n);

      await fileClaim();
      await assert.rejects(vault.connect(primaryArbiter).approveDiagnosedClaim(1n, payout, decisionHash), /ClaimNotPending/);
      assert.deepEqual(Array.from(await vault.getClaims(1n), (item) => item.id), [1n, 2n]);
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 2n);
    });

    it("requires a decision hash and a positive eligible repair cost", async function () {
      await fileClaim();
      const arbiterVault = vault.connect(primaryArbiter);
      await assert.rejects(arbiterVault.approveDiagnosedClaim(1n, 0n, decisionHash), /InvalidEligibleRepairCost/);
      await assert.rejects(arbiterVault.approveDiagnosedClaim(1n, payout, ethers.ZeroHash), /InvalidDecisionHash/);
      await assert.rejects(arbiterVault.rejectClaim(1n, ethers.ZeroHash), /InvalidDecisionHash/);
      assert.equal((await vault.getClaim(1n)).status, 1n); // Pending
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 1n);
      assert.equal(await vault.totalReserved(), reserve);
    });

    it("prevents a second decision or payout on an approved claim", async function () {
      await fileClaim();
      const arbiterVault = vault.connect(primaryArbiter);
      await (await arbiterVault.approveDiagnosedClaim(1n, payout, decisionHash)).wait();
      await assert.rejects(arbiterVault.approveDiagnosedClaim(1n, payout, decisionHash), /ClaimNotPending/);
      await assert.rejects(arbiterVault.rejectClaim(1n, reasonHash), /ClaimNotPending/);
      assert.equal(await token.balanceOf(buyer.address), payout);
      assert.equal(await vault.totalReserved(), reserve - payout);
    });

    it("limits settlement to the assigned arbiters", async function () {
      await fileClaim();
      await (await vault.setArbiter(outsider.address, true)).wait();
      await assert.rejects(vault.approveDiagnosedClaim(1n, payout, decisionHash), /NotAssignedArbiter/);
      await assert.rejects(vault.connect(seller).rejectClaim(1n, reasonHash), /NotAssignedArbiter/);
      await assert.rejects(vault.connect(outsider).approveDiagnosedClaim(1n, payout, decisionHash), /NotAssignedArbiter/);
      assert.equal((await vault.getClaim(1n)).status, 1n); // Pending
    });

    it("allows the fallback arbiter to approve exactly seven days after filing", async function () {
      await fileClaim();
      assert.equal(await vault.FALLBACK_DELAY(), fallbackDelay);
      const { filedAt } = await vault.getClaim(1n);
      const eligibleAt = filedAt + fallbackDelay;
      const fallbackVault = vault.connect(fallbackArbiter);

      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(eligibleAt - 1n)]);
      await ethers.provider.send("evm_mine", []);
      await assert.rejects(fallbackVault.approveDiagnosedClaim.staticCall(1n, payout, decisionHash), /FallbackNotEligible/);
      await assert.rejects(fallbackVault.rejectClaim.staticCall(1n, reasonHash), /FallbackNotEligible/);

      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(eligibleAt)]);
      await (await fallbackVault.approveDiagnosedClaim(1n, payout, decisionHash, { gasLimit: 500_000n })).wait();
      const claim = await vault.getClaim(1n);
      assert.equal(claim.resolvedBy, fallbackArbiter.address);
      assert.equal(claim.resolvedAt, eligibleAt);
      assert.equal(await token.balanceOf(buyer.address), payout);
      await assert.rejects(vault.connect(primaryArbiter).rejectClaim(1n, reasonHash), /ClaimNotPending/);
    });

    it("keeps timely claims pending after expiry and lets the primary decide later", async function () {
      const { device } = await vault.getPassport(1n);
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt - 1n)]);
      await fileClaim();
      assert.equal((await vault.getClaim(1n)).filedAt, device.expiresAt - 1n);

      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt + 365n * 24n * 60n * 60n)]);
      await ethers.provider.send("evm_mine", []);
      const expired = await vault.getPassport(1n);
      assert.equal(expired.coverageStatus, 3n); // Expired
      assert.equal(expired.device.pendingClaimId, 1n);
      assert.equal(expired.device.reserveRemaining, reserve);
      await assert.rejects(
        vault.connect(buyer).transferFrom(buyer.address, resaleBuyer.address, 1n),
        /PassportTransferLocked/,
      );

      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, payout, decisionHash)).wait();
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 0n);
      assert.equal(await token.balanceOf(buyer.address), payout);
    });

    it("prevents self-settlement and lets the fallback reject after the delay", async function () {
      await (await vault.connect(buyer).transferFrom(buyer.address, primaryArbiter.address, 1n)).wait();
      const arbiterVault = vault.connect(primaryArbiter);
      await (await arbiterVault.fileClaim(1n, evidenceHash, detailsHash)).wait();

      await assert.rejects(arbiterVault.approveDiagnosedClaim(1n, payout, decisionHash), /ClaimantCannotArbitrate/);
      await assert.rejects(arbiterVault.rejectClaim(1n, reasonHash), /ClaimantCannotArbitrate/);
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 1n);
      assert.equal(await vault.totalReserved(), reserve);

      const { filedAt } = await vault.getClaim(1n);
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(filedAt + fallbackDelay)]);
      await (await vault.connect(fallbackArbiter).rejectClaim(1n, reasonHash, { gasLimit: 500_000n })).wait();
      assert.equal((await vault.getClaim(1n)).resolvedBy, fallbackArbiter.address);
      assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 0n);
      await (await arbiterVault.transferFrom(primaryArbiter.address, resaleBuyer.address, 1n)).wait();
      assert.equal(await vault.ownerOf(1n), resaleBuyer.address);
    });

    it("preserves an existing assignment when the admin removes approval for new registrations", async function () {
      await (await vault.setArbiter(primaryArbiter.address, false)).wait();
      await fileClaim();

      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, payout, decisionHash)).wait();
      assert.equal(await vault.approvedArbiters(primaryArbiter.address), false);
      assert.equal((await vault.getClaim(1n)).resolvedBy, primaryArbiter.address);
    });

    it("marks the warranty exhausted when an approved payout uses the full reserve", async function () {
      await fileClaim();
      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, reserve, decisionHash)).wait();

      const { device, coverageStatus } = await vault.getPassport(1n);
      assert.equal(coverageStatus, 2n); // Exhausted
      assert.equal(device.reserveRemaining, 0n);
      assert.equal(await vault.totalReserved(), 0n);
      assert.equal(await token.balanceOf(buyer.address), reserve);
      await assert.rejects(vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash), /NoReserveRemaining/);
    });

    it("caps an above-reserve diagnosis at the remaining reserve and protects a second passport's funds", async function () {
      const secondReserve = ethers.parseUnits("30", 6);
      await fundSeller(secondReserve + initialFee);
      await (
        await vault.connect(seller).registerDevice({
          ...registration,
          imeiCommitment: ethers.id("another-claim-device"),
          reserve: secondReserve,
        })
      ).wait();
      await fileClaim();
      await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, payout, decisionHash)).wait();
      await fileClaim();
      const eligibleCost = ethers.MaxUint256;
      const receipt = await (await vault.connect(primaryArbiter).approveDiagnosedClaim(2n, eligibleCost, decisionHash)).wait();
      const resolved = receipt.logs.find((log) => log.fragment?.name === "ClaimResolved");
      assert.equal(resolved.args.eligibleRepairCost, eligibleCost);
      assert.equal(resolved.args.approvedAmount, reserve - payout);
      const capped = await vault.getClaim(2n);
      assert.equal(capped.eligibleRepairCost, eligibleCost);
      assert.equal(capped.approvedAmount, reserve - payout);
      assert.equal(await token.balanceOf(buyer.address), reserve);
      assert.equal((await vault.sellerStats(seller.address)).paidToClaimants, reserve);
      assert.equal((await vault.getPassport(1n)).device.reserveRemaining, 0n);
      assert.equal((await vault.getPassport(2n)).device.reserveRemaining, secondReserve);
      assert.equal((await vault.getClaims(2n)).length, 0);
      assert.equal(await vault.totalReserved(), secondReserve);
      assert.equal(await token.balanceOf(vaultAddress), secondReserve);
    });

    it("rejects unknown claims and claim history reads for unknown passports", async function () {
      const arbiterVault = vault.connect(primaryArbiter);
      await assert.rejects(vault.getClaim(1n), /ClaimNotFound/);
      await assert.rejects(arbiterVault.approveDiagnosedClaim(1n, payout, decisionHash), /ClaimNotFound/);
      await assert.rejects(arbiterVault.rejectClaim(1n, reasonHash), /ClaimNotFound/);
      await assert.rejects(vault.getClaims(2n), /PassportNotFound/);
    });
  });

  describe("reserve refunds and repair history", function () {
    const payout = ethers.parseUnits("12", 6);
    const evidenceHash = ethers.id("refund-test-evidence");
    const detailsHash = ethers.id("refund-test-details");
    const decisionHash = ethers.id("refund-test-decision");
    const repairHash = ethers.id("sample-repair-report");

    beforeEach(async function () {
      await fundSeller();
      await (await vault.connect(seller).registerDevice(registration)).wait();
    });

    async function mineAt(timestamp) {
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(timestamp)]);
      await ethers.provider.send("evm_mine", []);
    }

    describe("expired reserve withdrawals", function () {
      beforeEach(async function () {
        await (await vault.connect(seller).startWarranty(1n, buyer.address)).wait();
      });

      it("blocks withdrawal one second before expiry", async function () {
        const { device } = await vault.getPassport(1n);
        await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt - 1n)]);
        await assert.rejects(
          vault.connect(seller).withdrawReserve(1n, { gasLimit: 500_000n }),
          /WarrantyNotExpired/,
        );
        assert.equal((await vault.getPassport(1n)).device.reserveRemaining, reserve);
        assert.equal(await token.balanceOf(vaultAddress), reserve);
      });

      it("returns the unused reserve at the exact expiry and preserves the resold passport and history", async function () {
        await (await vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash)).wait();
        await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, payout, decisionHash)).wait();
        assert.equal((await vault.getHistory(1n)).length, 0);
        await (await vault.connect(primaryArbiter).addServiceRecord(1n, repairHash)).wait();
        await (await vault.connect(buyer).transferFrom(buyer.address, resaleBuyer.address, 1n)).wait();

        const { device } = await vault.getPassport(1n);
        const [claimBefore] = await vault.getClaims(1n);
        const [repairBefore] = await vault.getHistory(1n);
        const sellerBalance = await token.balanceOf(seller.address);
        await ethers.provider.send("evm_setNextBlockTimestamp", [Number(device.expiresAt)]);
        const receipt = await (await vault.connect(seller).withdrawReserve(1n, { gasLimit: 500_000n })).wait();
        const block = await ethers.provider.getBlock(receipt.blockNumber);
        const event = receipt.logs.find(
          (log) => log.address === vaultAddress && log.fragment?.name === "ReserveWithdrawn",
        );
        assert.ok(event);
        assert.equal(event.args.tokenId, 1n);
        assert.equal(event.args.seller, seller.address);
        assert.equal(event.args.amount, reserve - payout);
        assert.equal(BigInt(block.timestamp), device.expiresAt);

        assert.equal(await token.balanceOf(seller.address), sellerBalance + reserve - payout);
        assert.equal(await token.balanceOf(buyer.address), payout);
        assert.equal(await token.balanceOf(treasury.address), initialFee);
        assert.equal(await token.balanceOf(vaultAddress), 0n);
        assert.equal(await vault.totalReserved(), 0n);

        const expired = await vault.getPassport(1n);
        assert.equal(expired.currentOwner, resaleBuyer.address);
        assert.equal(await vault.ownerOf(1n), resaleBuyer.address);
        assert.equal(expired.coverageStatus, 3n); // Expired
        assert.equal(expired.device.activatedAt, device.activatedAt);
        assert.equal(expired.device.expiresAt, device.expiresAt);
        assert.equal(expired.device.initialReserve, reserve);
        assert.equal(expired.device.reserveRemaining, 0n);
        assert.deepEqual(Array.from((await vault.getClaims(1n))[0]), Array.from(claimBefore));
        assert.deepEqual(Array.from((await vault.getHistory(1n))[0]), Array.from(repairBefore));

        const stats = await vault.sellerStats(seller.address);
        assert.equal(stats.registeredCount, 1n);
        assert.equal(stats.activatedCount, 1n);
        assert.equal(stats.cancelledCount, 0n);
        assert.equal(stats.reserveFunded, reserve);
        assert.equal(stats.reserveLocked, 0n);
        assert.equal(stats.paidToClaimants, payout);
        assert.equal(stats.returnedToSeller, reserve - payout);
        await assert.rejects(vault.connect(seller).withdrawReserve(1n), /NoReserveRemaining/);
      });

      it("allows only the original seller to withdraw even if their approval has been revoked", async function () {
        await (await vault.setSeller(seller.address, false)).wait();
        await (await vault.setSeller(outsider.address, true)).wait();
        const { device } = await vault.getPassport(1n);
        await mineAt(device.expiresAt);

        await assert.rejects(vault.withdrawReserve(1n), /NotRegistrationSeller/);
        await assert.rejects(vault.connect(buyer).withdrawReserve(1n), /NotRegistrationSeller/);
        await assert.rejects(vault.connect(outsider).withdrawReserve(1n), /NotRegistrationSeller/);
        assert.equal(await vault.totalReserved(), reserve);

        const sellerBalance = await token.balanceOf(seller.address);
        await (await vault.connect(seller).withdrawReserve(1n)).wait();
        assert.equal(await token.balanceOf(seller.address), sellerBalance + reserve);
      });

      it("keeps an expired reserve locked until the pending claim is resolved", async function () {
        await (await vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash)).wait();
        const { device } = await vault.getPassport(1n);
        await mineAt(device.expiresAt);

        await assert.rejects(vault.connect(seller).withdrawReserve(1n), /ClaimAlreadyPending/);
        assert.equal(await token.balanceOf(vaultAddress), reserve);
        assert.equal(await vault.totalReserved(), reserve);
        assert.equal((await vault.getPassport(1n)).device.pendingClaimId, 1n);

        await (await vault.connect(primaryArbiter).rejectClaim(1n, decisionHash)).wait();
        const sellerBalance = await token.balanceOf(seller.address);
        await (await vault.connect(seller).withdrawReserve(1n)).wait();
        assert.equal(await token.balanceOf(seller.address), sellerBalance + reserve);
        assert.equal(await token.balanceOf(buyer.address), 0n);
        assert.equal((await vault.getClaim(1n)).status, 3n); // Rejected
      });

      it("rejects a withdrawal after the reserve has been exhausted by a claim", async function () {
        await (await vault.connect(buyer).fileClaim(1n, evidenceHash, detailsHash)).wait();
        await (await vault.connect(primaryArbiter).approveDiagnosedClaim(1n, reserve, decisionHash)).wait();
        const { device } = await vault.getPassport(1n);
        await mineAt(device.expiresAt);

        await assert.rejects(vault.connect(seller).withdrawReserve(1n), /NoReserveRemaining/);
        assert.equal((await vault.sellerStats(seller.address)).returnedToSeller, 0n);
      });

      it("keeps a second device's reserve fully backed when the first expires and is refunded", async function () {
        const secondReserve = ethers.parseUnits("30", 6);
        await fundSeller(secondReserve + initialFee);
        const sellerVault = vault.connect(seller);
        await (
          await sellerVault.registerDevice({
            ...registration,
            imeiCommitment: ethers.id("second-refund-device"),
            warrantyDurationSeconds: 2n * warrantyDurationSeconds,
            reserve: secondReserve,
          })
        ).wait();
        await (await sellerVault.startWarranty(2n, resaleBuyer.address)).wait();
        const { device } = await vault.getPassport(1n);
        await mineAt(device.expiresAt);
        await (await sellerVault.withdrawReserve(1n)).wait();

        const second = await vault.getPassport(2n);
        assert.equal(second.coverageStatus, 1n); // Active
        assert.equal(second.device.reserveRemaining, secondReserve);
        assert.equal(await token.balanceOf(vaultAddress), secondReserve);
        assert.equal(await vault.totalReserved(), secondReserve);
        const stats = await vault.sellerStats(seller.address);
        assert.equal(stats.reserveFunded, reserve + secondReserve);
        assert.equal(stats.reserveLocked, secondReserve);
        assert.equal(stats.returnedToSeller, reserve);
      });
    });

    it("rejects expired-reserve withdrawal on unsold, cancelled, or unknown passports", async function () {
      const sellerVault = vault.connect(seller);
      await assert.rejects(sellerVault.withdrawReserve(1n), /DeviceNotActivated/);
      await (await sellerVault.cancelRegistration(1n)).wait();
      await assert.rejects(sellerVault.withdrawReserve(1n), /DeviceNotActivated/);
      await assert.rejects(sellerVault.withdrawReserve(2n), /PassportNotFound/);
    });

    describe("service records", function () {
      it("appends records in order from both assigned arbiters before sale and after expiry", async function () {
        assert.equal((await vault.getHistory(1n)).length, 0);
        const first = await (await vault.connect(fallbackArbiter).addServiceRecord(1n, repairHash)).wait();
        await (await vault.connect(seller).startWarranty(1n, buyer.address)).wait();
        await (await vault.setArbiter(primaryArbiter.address, false)).wait();
        const { device } = await vault.getPassport(1n);
        await mineAt(device.expiresAt);
        const secondHash = ethers.id("sample-follow-up-repair");
        const second = await (await vault.connect(primaryArbiter).addServiceRecord(1n, secondHash)).wait();

        const history = await vault.connect(outsider).getHistory(1n);
        assert.equal(history.length, 2);
        const expected = [
          { receipt: first, hash: repairHash, arbiter: fallbackArbiter.address },
          { receipt: second, hash: secondHash, arbiter: primaryArbiter.address },
        ];
        for (const [index, record] of expected.entries()) {
          const block = await ethers.provider.getBlock(record.receipt.blockNumber);
          const event = record.receipt.logs.find(
            (log) => log.address === vaultAddress && log.fragment?.name === "ServiceRecordAdded",
          );
          assert.ok(event);
          assert.equal(event.args.tokenId, 1n);
          assert.equal(event.args.recordIndex, BigInt(index));
          assert.equal(event.args.recordHash, record.hash);
          assert.equal(event.args.arbiter, record.arbiter);
          assert.equal(event.args.recordedAt, BigInt(block.timestamp));
          assert.equal(history[index].recordHash, record.hash);
          assert.equal(history[index].arbiter, record.arbiter);
          assert.equal(history[index].recordedAt, BigInt(block.timestamp));
        }
        assert.ok(history[1].recordedAt > history[0].recordedAt);
        assert.equal(await vault.totalReserved(), reserve);
      });

      it("requires an assigned arbiter and a nonzero document hash", async function () {
        await (await vault.setArbiter(outsider.address, true)).wait();
        await assert.rejects(vault.connect(outsider).addServiceRecord(1n, repairHash), /NotServiceArbiter/);
        await assert.rejects(vault.addServiceRecord(1n, repairHash), /NotServiceArbiter/);
        await assert.rejects(
          vault.connect(primaryArbiter).addServiceRecord(1n, ethers.ZeroHash),
          /InvalidServiceRecordHash/,
        );
        assert.equal((await vault.getHistory(1n)).length, 0);
      });

      it("prevents an assigned arbiter from authenticating a repair on their own passport", async function () {
        await (await vault.connect(seller).startWarranty(1n, primaryArbiter.address)).wait();
        await assert.rejects(
          vault.connect(primaryArbiter).addServiceRecord(1n, repairHash),
          /OwnerCannotRecordService/,
        );
        await (await vault.connect(fallbackArbiter).addServiceRecord(1n, repairHash)).wait();
        const [record] = await vault.getHistory(1n);
        assert.equal(record.arbiter, fallbackArbiter.address);
      });

      it("preserves archived service records and rejects new records on cancelled or unknown passports", async function () {
        const arbiterVault = vault.connect(primaryArbiter);
        await (await arbiterVault.addServiceRecord(1n, repairHash)).wait();
        await (await vault.connect(seller).cancelRegistration(1n)).wait();

        await assert.rejects(arbiterVault.addServiceRecord(1n, repairHash), /PassportCancelled/);
        await assert.rejects(arbiterVault.addServiceRecord(2n, repairHash), /PassportNotFound/);
        await assert.rejects(vault.getHistory(2n), /PassportNotFound/);
        const history = await vault.getHistory(1n);
        assert.equal(history.length, 1);
        assert.equal(history[0].recordHash, repairHash);
      });
    });
  });
});
