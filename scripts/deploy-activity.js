const hre = require("hardhat");

async function main() {
  const initialAdmin = "0x...";   // Multi-sig — DEFAULT_ADMIN_ROLE
  const initialRelayer = "0x..."; // Backend signing key — RELAYER_ROLE
  const initialPauser = "0x...";  // Ops key — PAUSER_ROLE

  console.log("Deploying MedesyActivityTracker...");

  const MedesyActivityTracker = await hre.ethers.getContractFactory("MedesyActivityTracker");
  const activityTracker = await MedesyActivityTracker.deploy(initialAdmin, initialRelayer, initialPauser);
  
  await activityTracker.waitForDeployment();
  
  console.log(`MedesyActivityTracker deployed to: ${await activityTracker.getAddress()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});