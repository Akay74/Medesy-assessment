const hre = require("hardhat");
const {
  requireAddress,
  requireDeployer,
  enforceAdminCustody,
  requireTokenContract,
  verifyRoleCustody,
} = require("./lib/deploy-utils");

async function main() {
  // Constructor addresses come from the environment — addresses only, never keys.
  const initialAdmin = requireAddress("DEPLOY_ADMIN");       // Gnosis Safe — DEFAULT_ADMIN_ROLE + PAUSER_ROLE
  const initialRewarder = requireAddress("DEPLOY_REWARDER"); // backend reward key's address — REWARD_ROLE
  const initialRelayer = requireAddress("DEPLOY_RELAYER");   // backend relayer key's address — RELAYER_ROLE
  const rewardTokenAddress = await requireTokenContract("REWARD_TOKEN_ADDRESS"); // immutable — no setter exists

  await enforceAdminCustody(initialAdmin);
  const deployer = await requireDeployer();

  console.log(`Deploying ReferralSystem (deployer: ${deployer.address})...`);

  const ReferralSystem = await hre.ethers.getContractFactory("ReferralSystem");
  const referralSystem = await ReferralSystem.deploy(initialAdmin, initialRewarder, initialRelayer, rewardTokenAddress);

  await referralSystem.waitForDeployment();
  const address = await referralSystem.getAddress();
  console.log(`ReferralSystem deployed to: ${address}`);
  console.log(`Reward token (immutable): ${rewardTokenAddress}`);

  console.log("Verifying role custody:");
  await verifyRoleCustody(
    referralSystem,
    [
      ["DEFAULT_ADMIN_ROLE", await referralSystem.ADMIN_ROLE(), initialAdmin],
      ["PAUSER_ROLE", await referralSystem.PAUSER_ROLE(), initialAdmin],
      ["REWARD_ROLE", await referralSystem.REWARD_ROLE(), initialRewarder],
      ["RELAYER_ROLE", await referralSystem.RELAYER_ROLE(), initialRelayer],
    ],
    deployer.address
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
