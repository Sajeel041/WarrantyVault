const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { artifacts, ethers } = require("hardhat");
const { contractNames, deploymentPath, getLocalContext, readDeployment, isLiveDeployment } = require("./local-deployment");

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx" });
  try {
    await fs.rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true });
  }
}

async function deployContract(name, signer, args, artifact) {
  const factory = await ethers.getContractFactory(name, signer);
  const contract = await factory.deploy(...args);
  const receipt = await contract.deploymentTransaction().wait();
  const address = await contract.getAddress();
  const code = await ethers.provider.getCode(address);
  if (receipt?.status !== 1 || code === "0x") throw new Error(`${name} deployment could not be verified.`);

  console.log(`${name} deployed to ${address} in block ${receipt.blockNumber}.`);
  return {
    address,
    transactionHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    codeHash: ethers.keccak256(code),
    buildHash: ethers.keccak256(artifact.bytecode),
  };
}

async function main() {
  const { signers, ...context } = await getLocalContext();
  const mockArtifact = await artifacts.readArtifact("MockUSDC");
  const vaultArtifact = await artifacts.readArtifact("WarrantyVault");
  const previous = await readDeployment();
  let deployment;

  if (
    await isLiveDeployment(previous, context) &&
    previous.contracts.MockUSDC.buildHash === ethers.keccak256(mockArtifact.bytecode) &&
    previous.contracts.WarrantyVault.buildHash === ethers.keccak256(vaultArtifact.bytecode)
  ) {
    deployment = previous;
    console.log(`Reusing MockUSDC at ${deployment.contracts.MockUSDC.address}.`);
    console.log(`Reusing WarrantyVault at ${deployment.contracts.WarrantyVault.address}.`);
  } else {
    const mock = await deployContract("MockUSDC", signers.admin, [], mockArtifact);
    const vault = await deployContract("WarrantyVault", signers.admin, [
      context.accounts.admin,
      mock.address,
      context.accounts.treasury,
      ethers.parseUnits("2", 6),
    ], vaultArtifact);
    deployment = { ...context, contracts: { MockUSDC: mock, WarrantyVault: vault } };
  }

  const compiledArtifacts = { MockUSDC: mockArtifact, WarrantyVault: vaultArtifact };
  const frontendContracts = Object.fromEntries(contractNames.map((name) => {
    const { address, blockNumber, codeHash } = deployment.contracts[name];
    return [name, { address, blockNumber, codeHash, abi: compiledArtifacts[name].abi }];
  }));
  const frontendPath = path.join(__dirname, "..", "..", "frontend", "contracts", `${context.chainId}.json`);
  await writeJson(frontendPath, {
    network: context.network,
    chainId: context.chainId,
    rpcUrl: context.rpcUrl,
    contracts: frontendContracts,
  });
  await writeJson(deploymentPath, deployment);
  console.log(`Wrote the deployment manifest and frontend ABIs for chain ${context.chainId}.`);
}

main().catch((error) => {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
});
