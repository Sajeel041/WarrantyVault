const { writeFile } = require("node:fs/promises");
const { join } = require("node:path");
const { artifacts } = require("hardhat");

async function main() {
  const { abi } = await artifacts.readArtifact("WarrantyVault");
  const target = join(__dirname, "..", "..", "frontend", "contracts", "WarrantyVault.abi.json");
  await writeFile(target, `${JSON.stringify(abi, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
