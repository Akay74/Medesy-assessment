const hre = require("hardhat");
const {
  requireAddress,
  requireDeployer,
  enforceAdminCustody,
  verifyRoleCustody,
} = require("./lib/deploy-utils");

async function main() {
  // Constructor addresses come from the environment — addresses only, never keys.
  const initialAdmin = requireAddress("DEPLOY_ADMIN");       // Gnosis Safe — DEFAULT_ADMIN_ROLE + PAUSER_ROLE
  const initialRewarder = requireAddress("DEPLOY_REWARDER"); // backend reward key's address — REWARD_ROLE
  const initialRelayer = requireAddress("DEPLOY_RELAYER");   // backend relayer key's address — RELAYER_ROLE

  await enforceAdminCustody(initialAdmin);
  const deployer = await requireDeployer();

  console.log(`Deploying CarePointsLedger (deployer: ${deployer.address})...`);

  const CarePointsLedger = await hre.ethers.getContractFactory("CarePointsLedger");
  const ledger = await CarePointsLedger.deploy(initialAdmin, initialRewarder, initialRelayer);

  await ledger.waitForDeployment();
  const address = await ledger.getAddress();
  console.log(`CarePointsLedger deployed to: ${address}`);

  console.log("Verifying role custody:");
  await verifyRoleCustody(
    ledger,
    [
      ["DEFAULT_ADMIN_ROLE", await ledger.ADMIN_ROLE(), initialAdmin],
      ["PAUSER_ROLE", await ledger.PAUSER_ROLE(), initialAdmin],
      ["REWARD_ROLE", await ledger.REWARD_ROLE(), initialRewarder],
      ["RELAYER_ROLE", await ledger.RELAYER_ROLE(), initialRelayer],
    ],
    deployer.address
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
