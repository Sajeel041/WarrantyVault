const path = require("node:path");

require("dotenv").config({ path: path.join(__dirname, ".env") });
require("@nomicfoundation/hardhat-ethers");

const fujiPrivateKey = process.env.FUJI_PRIVATE_KEY?.trim();
if (fujiPrivateKey && !/^0x[0-9a-f]{64}$/i.test(fujiPrivateKey)) {
  throw new Error("FUJI_PRIVATE_KEY must be a 32-byte hexadecimal key with a 0x prefix.");
}

/** @type {import("hardhat/config").HardhatUserConfig} */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
    },
  },
  defaultNetwork: "hardhat",
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    fuji: {
      url: process.env.FUJI_RPC_URL?.trim() || "https://api.avax-test.network/ext/bc/C/rpc",
      chainId: 43113,
      accounts: fujiPrivateKey ? [fujiPrivateKey] : [],
    },
  },
};
