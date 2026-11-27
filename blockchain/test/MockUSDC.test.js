const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

describe("MockUSDC", function () {
  const faucetAmount = ethers.parseUnits("1000", 6);
  let token;
  let seller;
  let buyer;
  let spender;

  beforeEach(async function () {
    [seller, buyer, spender] = await ethers.getSigners();
    token = await ethers.deployContract("MockUSDC");
    await token.waitForDeployment();
  });

  it("uses the expected metadata and starts with zero supply", async function () {
    assert.equal(await token.name(), "Mock USD Coin");
    assert.equal(await token.symbol(), "mUSDC");
    assert.equal(await token.decimals(), 6n);
    assert.equal(await token.totalSupply(), 0n);
  });

  it("mints 1,000 mUSDC to a non-deployer on each faucet call", async function () {
    await (await token.connect(buyer).faucet()).wait();
    assert.equal(await token.balanceOf(buyer.address), faucetAmount);

    await (await token.connect(buyer).faucet()).wait();
    assert.equal(await token.balanceOf(buyer.address), 2n * faucetAmount);
    assert.equal(await token.balanceOf(seller.address), 0n);
    assert.equal(await token.totalSupply(), 2n * faucetAmount);
  });

  it("transfers tokens between accounts without changing supply", async function () {
    const amount = ethers.parseUnits("20", 6);
    await (await token.connect(seller).faucet()).wait();
    await (await token.connect(seller).transfer(buyer.address, amount)).wait();

    assert.equal(await token.balanceOf(seller.address), faucetAmount - amount);
    assert.equal(await token.balanceOf(buyer.address), amount);
    assert.equal(await token.totalSupply(), faucetAmount);
  });

  it("lets an approved spender transfer tokens and reduces the allowance", async function () {
    const approval = ethers.parseUnits("12", 6);
    const amount = ethers.parseUnits("5", 6);
    await (await token.connect(seller).faucet()).wait();
    await (await token.connect(seller).approve(spender.address, approval)).wait();
    assert.equal(await token.allowance(seller.address, spender.address), approval);

    await (await token.connect(spender).transferFrom(seller.address, buyer.address, amount)).wait();

    assert.equal(await token.allowance(seller.address, spender.address), approval - amount);
    assert.equal(await token.balanceOf(seller.address), faucetAmount - amount);
    assert.equal(await token.balanceOf(buyer.address), amount);
  });

  it("rejects a transfer above the sender's balance", async function () {
    await assert.rejects(
      token.connect(seller).transfer(buyer.address, ethers.parseUnits("1", 6)),
      /ERC20InsufficientBalance/,
    );
  });

  it("rejects delegated spending above the allowance", async function () {
    const approval = ethers.parseUnits("12", 6);
    const amount = ethers.parseUnits("13", 6);
    await (await token.connect(seller).faucet()).wait();
    await (await token.connect(seller).approve(spender.address, approval)).wait();

    await assert.rejects(
      token.connect(spender).transferFrom(seller.address, buyer.address, amount),
      /ERC20InsufficientAllowance/,
    );
    assert.equal(await token.allowance(seller.address, spender.address), approval);
  });
});
