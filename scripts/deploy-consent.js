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

  console.log(`Deploying ConsentSystem (deployer: ${deployer.address})...`);

  const ConsentSystem = await hre.ethers.getContractFactory("ConsentSystem");
  const consentSystem = await ConsentSystem.deploy(initialAdmin, initialRelayer, initialPauser);

  await consentSystem.waitForDeployment();
  const address = await consentSystem.getAddress();
  console.log(`ConsentSystem deployed to: ${address}`);

  console.log("Verifying role custody:");
  await verifyRoleCustody(
    consentSystem,
    [
      ["DEFAULT_ADMIN_ROLE", await consentSystem.ADMIN_ROLE(), initialAdmin],
      ["RELAYER_ROLE", await consentSystem.RELAYER_ROLE(), initialRelayer],
      ["PAUSER_ROLE", await consentSystem.PAUSER_ROLE(), initialPauser],
    ],
    deployer.address
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
