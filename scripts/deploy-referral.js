const hre = require("hardhat");

async function main() {
  const initialAdmin = "0x...";       // Multi-sig — DEFAULT_ADMIN_ROLE + PAUSER_ROLE
  const initialRewarder = "0x...";    // Backend reward engine key — REWARD_ROLE
  const initialRelayer = "0x...";     // Backend registration key — RELAYER_ROLE
  const rewardTokenAddress = "0x..."; // ERC20 reward token address

  console.log("Deploying ReferralSystem...");

  const ReferralSystem = await hre.ethers.getContractFactory("ReferralSystem");
  const referralSystem = await ReferralSystem.deploy(initialAdmin, initialRewarder, initialRelayer, rewardTokenAddress);
  
  await referralSystem.waitForDeployment();
  
  console.log(`ReferralSystem deployed to: ${await referralSystem.getAddress()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});