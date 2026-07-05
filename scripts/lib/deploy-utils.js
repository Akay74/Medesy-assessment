const hre = require("hardhat");

const BASE_MAINNET_CHAIN_ID = 8453n;
const HARDHAT_CHAIN_ID = 31337n;

/**
 * Read a constructor address from the environment, failing fast — before any
 * network call — with an error naming exactly which variable is wrong.
 * Addresses only: this repo never handles the keys behind these identities.
 */
function requireAddress(envName) {
  const value = process.env[envName];
  if (!value || value === "0x...") {
    throw new Error(
      `${envName} is not set. Deploy scripts read constructor addresses from the ` +
      `environment (see .env.example) — nothing is hardcoded.`
    );
  }
  if (!hre.ethers.isAddress(value)) {
    throw new Error(`${envName}=${value} is not a valid Ethereum address.`);
  }
  return hre.ethers.getAddress(value);
}

/** The deployer signer, or a clear error if DEPLOYER_PRIVATE_KEY is missing. */
async function requireDeployer() {
  const [deployer] = await hre.ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "No deployer account for this network — set DEPLOYER_PRIVATE_KEY in .env " +
      "(a dedicated key that holds no on-chain role after deploy)."
    );
  }
  return deployer;
}

/**
 * Custody rule from docs/admin-custody-and-incident-response.md: production
 * admin must be the Gnosis Safe. On Base Mainnet an admin address with no
 * deployed code (an EOA) aborts the deploy; on testnets it only warns.
 */
async function enforceAdminCustody(adminAddress) {
  const { chainId } = await hre.ethers.provider.getNetwork();
  const isContract = (await hre.ethers.provider.getCode(adminAddress)) !== "0x";
  if (isContract) return;
  if (chainId === BASE_MAINNET_CHAIN_ID) {
    throw new Error(
      `DEPLOY_ADMIN ${adminAddress} has no code on Base Mainnet — production ` +
      `DEFAULT_ADMIN_ROLE must be the Gnosis Safe, never an EOA ` +
      `(docs/admin-custody-and-incident-response.md).`
    );
  }
  if (chainId !== HARDHAT_CHAIN_ID) {
    console.warn(`⚠ DEPLOY_ADMIN ${adminAddress} is an EOA (no code) — acceptable on testnet only.`);
  }
}

/** The reward token must be a deployed contract on any live network. */
async function requireTokenContract(envName) {
  const token = requireAddress(envName);
  const { chainId } = await hre.ethers.provider.getNetwork();
  if (chainId !== HARDHAT_CHAIN_ID && (await hre.ethers.provider.getCode(token)) === "0x") {
    throw new Error(`${envName}=${token} has no code on this network — not an ERC-20 contract.`);
  }
  return token;
}

/**
 * Post-deploy custody verification (deployment procedure §3 step 5):
 * every role sits with its intended address and the deployer holds nothing.
 */
async function verifyRoleCustody(contract, expectedRoles, deployerAddress) {
  for (const [label, roleId, holder] of expectedRoles) {
    if (!(await contract.hasRole(roleId, holder))) {
      throw new Error(`Custody check failed: ${holder} does not hold ${label}.`);
    }
    console.log(`  ✓ ${label} → ${holder}`);
  }
  const adminRole = await contract.DEFAULT_ADMIN_ROLE();
  if (await contract.hasRole(adminRole, deployerAddress)) {
    throw new Error(
      `Custody check failed: deployer ${deployerAddress} holds DEFAULT_ADMIN_ROLE — ` +
      `it must hold no role post-deploy.`
    );
  }
  console.log(`  ✓ deployer ${deployerAddress} holds no admin role`);
}

module.exports = { requireAddress, requireDeployer, enforceAdminCustody, requireTokenContract, verifyRoleCustody };
