const hre = require("hardhat");
const {
  requireAddress,
  requireDeployer,
  enforceAdminCustody,
  verifyRoleCustody,
} = require("./lib/deploy-utils");

async function main() {
  // Constructor addresses come from the environment — addresses only, never keys.
  const initialAdmin = requireAddress("DEPLOY_ADMIN");     // Gnosis Safe — DEFAULT_ADMIN_ROLE
  const initialRelayer = requireAddress("DEPLOY_RELAYER"); // backend relayer key's address — RELAYER_ROLE
  const initialPauser = requireAddress("DEPLOY_PAUSER");   // ops key's address — PAUSER_ROLE

  await enforceAdminCustody(initialAdmin);
  const deployer = await requireDeployer();

  console.log(`Deploying MedesyActivityTracker (deployer: ${deployer.address})...`);

  const MedesyActivityTracker = await hre.ethers.getContractFactory("MedesyActivityTracker");
  const activityTracker = await MedesyActivityTracker.deploy(initialAdmin, initialRelayer, initialPauser);

  await activityTracker.waitForDeployment();
  const address = await activityTracker.getAddress();
  console.log(`MedesyActivityTracker deployed to: ${address}`);

  console.log("Verifying role custody:");
  await verifyRoleCustody(
    activityTracker,
    [
      ["DEFAULT_ADMIN_ROLE", await activityTracker.ADMIN_ROLE(), initialAdmin],
      ["RELAYER_ROLE", await activityTracker.RELAYER_ROLE(), initialRelayer],
      ["PAUSER_ROLE", await activityTracker.PAUSER_ROLE(), initialPauser],
    ],
    deployer.address
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
