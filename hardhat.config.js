require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200
      }
    }
  },
  networks: {
    hardhat: {
      chainId: 31337
    },
    // Deployments sign with DEPLOYER_PRIVATE_KEY — a dedicated key that holds
    // no on-chain role after deployment. The relayer/admin/pauser/rewarder
    // identities are constructor *addresses*; this repo never needs the
    // production relayer's private key (RELAYER_PRIVATE_KEY in .env is for
    // the src/ dev harness only).
    // Base Sepolia — staging/testnet
    baseSepolia: {
      url: process.env.RPC_URL || "https://sepolia.base.org",
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [],
      chainId: 84532
    },
    // Base Mainnet — production
    base: {
      url: process.env.MAINNET_RPC_URL || "https://mainnet.base.org",
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [],
      chainId: 8453
    }
  },
  etherscan: {
    // `base` and `baseSepolia` are built into hardhat-verify — no customChains needed.
    // Basescan runs on the unified Etherscan V2 API; one etherscan.io key covers both.
    apiKey: {
      base: process.env.ETHERSCAN_API_KEY || "",
      baseSepolia: process.env.ETHERSCAN_API_KEY || ""
    }
  }
};
