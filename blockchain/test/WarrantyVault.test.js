const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

describe("WarrantyVault registration", function () {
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
  let registration;

  beforeEach(async function () {
    [admin, seller, primaryArbiter, fallbackArbiter, treasury, outsider] = await ethers.getSigners();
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
});
