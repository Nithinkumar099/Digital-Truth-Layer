require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ path: "../.env" });

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    hardhat: {},
    localhost: {
      url: process.env.RPC_URL || "http://127.0.0.1:8545",
    },
    // Uncomment and configure for live testnets:
    // polygon_amoy: {
    //   url: process.env.POLYGON_AMOY_RPC_URL || "",
    //   accounts: process.env.DEPLOYER_PRIVATE_KEY
    //     ? [process.env.DEPLOYER_PRIVATE_KEY]
    //     : [],
    // },
    // sepolia: {
    //   url: process.env.SEPOLIA_RPC_URL || "",
    //   accounts: process.env.DEPLOYER_PRIVATE_KEY
    //     ? [process.env.DEPLOYER_PRIVATE_KEY]
    //     : [],
    // },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};
