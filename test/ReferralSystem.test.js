const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;

describe("ReferralSystem", function () {
  let referralSystem;
  let rewardToken;
  let admin, rewarder, relayer, pauser, user1, user2, referrer1, referrer2, unauthorized;
  let testUsers, testReferrers;

  beforeEach(async function () {
    [admin, rewarder, relayer, pauser, user1, user2, referrer1, referrer2, unauthorized] = await ethers.getSigners();

    testUsers = [];
    testReferrers = [];
    for (let i = 0; i < 10; i++) {
      testUsers.push(ethers.Wallet.createRandom().address);
      testReferrers.push(ethers.Wallet.createRandom().address);
    }

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    rewardToken = await MockERC20.deploy("Reward Token", "RWD", 18);
    await rewardToken.waitForDeployment();

    const ReferralSystem = await ethers.getContractFactory("ReferralSystem");
    referralSystem = await ReferralSystem.deploy(admin.address, rewarder.address, relayer.address, await rewardToken.getAddress());
    await referralSystem.waitForDeployment();

    // Fund the reward pool directly for claim tests.
    await rewardToken.mint(await referralSystem.getAddress(), ethers.parseEther("10000"));

    // Self-service registration is gated by VERIFIED_ROLE.
    const verifiedRole = await referralSystem.VERIFIED_ROLE();
    await referralSystem.connect(admin).grantRole(verifiedRole, user1.address);
    await referralSystem.connect(admin).grantRole(verifiedRole, user2.address);
  });

  describe("Deployment", function () {
    it("sets the (immutable) reward token", async function () {
      expect(await referralSystem.getRewardToken()).to.equal(await rewardToken.getAddress());
    });

    it("grants ADMIN/PAUSER to admin, REWARD_ROLE to rewarder, RELAYER_ROLE to relayer", async function () {
      expect(await referralSystem.hasRole(await referralSystem.DEFAULT_ADMIN_ROLE(), admin.address)).to.be.true;
      expect(await referralSystem.hasRole(await referralSystem.PAUSER_ROLE(), admin.address)).to.be.true;
      expect(await referralSystem.hasRole(await referralSystem.REWARD_ROLE(), rewarder.address)).to.be.true;
      expect(await referralSystem.hasRole(await referralSystem.RELAYER_ROLE(), relayer.address)).to.be.true;
    });

    it("reverts on any zero-address constructor arg", async function () {
      const ReferralSystem = await ethers.getContractFactory("ReferralSystem");
      const token = await rewardToken.getAddress();
      await expect(ReferralSystem.deploy(ethers.ZeroAddress, rewarder.address, relayer.address, token))
        .to.be.revertedWithCustomError(referralSystem, "InvalidAddress");
      await expect(ReferralSystem.deploy(admin.address, ethers.ZeroAddress, relayer.address, token))
        .to.be.revertedWithCustomError(referralSystem, "InvalidAddress");
      await expect(ReferralSystem.deploy(admin.address, rewarder.address, ethers.ZeroAddress, token))
        .to.be.revertedWithCustomError(referralSystem, "InvalidAddress");
      await expect(ReferralSystem.deploy(admin.address, rewarder.address, relayer.address, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(referralSystem, "InvalidAddress");
    });
  });

  describe("registerReferral (self-service)", function () {
    it("registers the caller under a referrer and counts it", async function () {
      await expect(referralSystem.connect(user1).registerReferral(referrer1.address))
        .to.emit(referralSystem, "ReferralRegistered")
        .withArgs(user1.address, referrer1.address);
      expect(await referralSystem.getReferrer(user1.address)).to.equal(referrer1.address);
      expect(await referralSystem.isRegistered(user1.address)).to.be.true;
      expect(await referralSystem.getReferralCount(referrer1.address)).to.equal(1);
    });

    it("reverts for a non-verified caller", async function () {
      await expect(referralSystem.connect(unauthorized).registerReferral(referrer1.address))
        .to.be.reverted;
    });

    it("prevents self-referral", async function () {
      await expect(referralSystem.connect(user1).registerReferral(user1.address))
        .to.be.revertedWithCustomError(referralSystem, "SelfReferral");
    });

    it("prevents double registration", async function () {
      await referralSystem.connect(user1).registerReferral(referrer1.address);
      await expect(referralSystem.connect(user1).registerReferral(referrer2.address))
        .to.be.revertedWithCustomError(referralSystem, "AlreadyReferralSet");
    });

    it("reverts on zero referrer", async function () {
      await expect(referralSystem.connect(user1).registerReferral(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(referralSystem, "InvalidAddress");
    });
  });

  describe("registerReferralFor", function () {
    it("relayer can register on behalf of a user", async function () {
      await expect(referralSystem.connect(relayer).registerReferralFor(user1.address, referrer1.address))
        .to.emit(referralSystem, "ReferralRegistered")
        .withArgs(user1.address, referrer1.address);
      expect(await referralSystem.getReferrer(user1.address)).to.equal(referrer1.address);
      expect(await referralSystem.getReferralCount(referrer1.address)).to.equal(1);
    });

    it("reverts for non-relayer", async function () {
      await expect(referralSystem.connect(unauthorized).registerReferralFor(user1.address, referrer1.address))
        .to.be.reverted;
    });

    it("enforces the same invariants as registerReferral", async function () {
      await expect(referralSystem.connect(relayer).registerReferralFor(user1.address, user1.address))
        .to.be.revertedWithCustomError(referralSystem, "SelfReferral");
      await referralSystem.connect(relayer).registerReferralFor(user1.address, referrer1.address);
      await expect(referralSystem.connect(relayer).registerReferralFor(user1.address, referrer2.address))
        .to.be.revertedWithCustomError(referralSystem, "AlreadyReferralSet");
    });

    it("is blocked while paused", async function () {
      await referralSystem.connect(admin).pause();
      await expect(referralSystem.connect(relayer).registerReferralFor(user1.address, referrer1.address))
        .to.be.revertedWithCustomError(referralSystem, "EnforcedPause");
    });
  });

  describe("batchRegisterReferral", function () {
    it("admin can batch register", async function () {
      const users = testUsers.slice(0, 5);
      const referrers = testReferrers.slice(0, 5);
      await expect(referralSystem.connect(admin).batchRegisterReferral(users, referrers))
        .to.emit(referralSystem, "ReferralRegistered");
      for (let i = 0; i < users.length; i++) {
        expect(await referralSystem.getReferrer(users[i])).to.equal(referrers[i]);
      }
    });

    it("reverts for non-admin", async function () {
      await expect(
        referralSystem.connect(unauthorized).batchRegisterReferral(testUsers.slice(0, 2), testReferrers.slice(0, 2))
      ).to.be.reverted;
    });

    it("reverts on array length mismatch", async function () {
      await expect(referralSystem.connect(admin).batchRegisterReferral(testUsers.slice(0, 3), testReferrers.slice(0, 5)))
        .to.be.revertedWithCustomError(referralSystem, "NoArrayParity");
    });

    it("reverts when exceeding the max batch size", async function () {
      const users = new Array(31).fill(user1.address);
      const referrers = new Array(31).fill(referrer1.address);
      await expect(referralSystem.connect(admin).batchRegisterReferral(users, referrers))
        .to.be.revertedWithCustomError(referralSystem, "BatchLimitExceeded");
    });
  });

  describe("reward allocation", function () {
    it("allocateReward credits a single referrer with running total", async function () {
      const amount = ethers.parseEther("10");
      await expect(referralSystem.connect(rewarder).allocateReward(referrer1.address, amount))
        .to.emit(referralSystem, "RewardsAllocated")
        .withArgs(referrer1.address, amount, amount);
      expect(await referralSystem.getRewardBalance(referrer1.address)).to.equal(amount);
    });

    it("allocateReward reverts on zero amount and for non-rewarder", async function () {
      await expect(referralSystem.connect(rewarder).allocateReward(referrer1.address, 0))
        .to.be.revertedWithCustomError(referralSystem, "InvalidInput");
      await expect(referralSystem.connect(unauthorized).allocateReward(referrer1.address, 1)).to.be.reverted;
    });

    it("batchAllocateRewards credits multiple referrers", async function () {
      await referralSystem.connect(rewarder).batchAllocateRewards(
        [referrer1.address, referrer2.address],
        [ethers.parseEther("3"), ethers.parseEther("5")]
      );
      expect(await referralSystem.getRewardBalance(referrer1.address)).to.equal(ethers.parseEther("3"));
      expect(await referralSystem.getRewardBalance(referrer2.address)).to.equal(ethers.parseEther("5"));
    });

    it("batchAllocateRewards reverts on any zero amount (fail-fast, no partial application)", async function () {
      await expect(referralSystem.connect(rewarder).batchAllocateRewards(
        [referrer1.address, referrer2.address],
        [0, ethers.parseEther("5")]
      )).to.be.revertedWithCustomError(referralSystem, "InvalidInput");
      expect(await referralSystem.getRewardBalance(referrer2.address)).to.equal(0);
    });

    it("batchAllocateRewards reverts for non-rewarder", async function () {
      await expect(
        referralSystem.connect(unauthorized).batchAllocateRewards([referrer1.address], [ethers.parseEther("1")])
      ).to.be.reverted;
    });
  });

  describe("reward pool solvency", function () {
    it("tracks total allocated and reverts allocations beyond the funded pool", async function () {
      expect(await referralSystem.getTotalAllocated()).to.equal(0);
      await referralSystem.connect(rewarder).allocateReward(referrer1.address, ethers.parseEther("100"));
      expect(await referralSystem.getTotalAllocated()).to.equal(ethers.parseEther("100"));

      // Pool holds 10000; allocating beyond the remaining headroom reverts.
      await expect(referralSystem.connect(rewarder).allocateReward(referrer2.address, ethers.parseEther("10000")))
        .to.be.revertedWithCustomError(referralSystem, "InsufficientRewardPool");
    });

    it("counts the whole batch against the pool", async function () {
      // Each amount fits alone, but together they exceed the 10000 pool.
      await expect(referralSystem.connect(rewarder).batchAllocateRewards(
        [referrer1.address, referrer2.address],
        [ethers.parseEther("8000"), ethers.parseEther("3000")]
      )).to.be.revertedWithCustomError(referralSystem, "InsufficientRewardPool");
      expect(await referralSystem.getTotalAllocated()).to.equal(0);
    });

    it("decrements total allocated on claim", async function () {
      await referralSystem.connect(rewarder).allocateReward(referrer1.address, ethers.parseEther("100"));
      await referralSystem.connect(referrer1).claimRewards();
      expect(await referralSystem.getTotalAllocated()).to.equal(0);
    });

    it("a fresh deposit creates headroom for further allocation", async function () {
      await referralSystem.connect(rewarder).allocateReward(referrer1.address, ethers.parseEther("10000"));
      await expect(referralSystem.connect(rewarder).allocateReward(referrer2.address, 1))
        .to.be.revertedWithCustomError(referralSystem, "InsufficientRewardPool");

      await rewardToken.mint(user1.address, ethers.parseEther("5000"));
      await rewardToken.connect(user1).approve(await referralSystem.getAddress(), ethers.parseEther("5000"));
      await referralSystem.connect(user1).depositRewardPool(ethers.parseEther("5000"));

      await expect(referralSystem.connect(rewarder).allocateReward(referrer2.address, ethers.parseEther("5000")))
        .to.not.be.reverted;
    });
  });

  describe("claimRewards", function () {
    beforeEach(async function () {
      await referralSystem.connect(rewarder).allocateReward(referrer1.address, ethers.parseEther("100"));
    });

    it("lets a referrer claim their balance", async function () {
      const before = await rewardToken.balanceOf(referrer1.address);
      await expect(referralSystem.connect(referrer1).claimRewards())
        .to.emit(referralSystem, "RewardsClaimed")
        .withArgs(referrer1.address, ethers.parseEther("100"));
      const after = await rewardToken.balanceOf(referrer1.address);
      expect(after - before).to.equal(ethers.parseEther("100"));
      expect(await referralSystem.getRewardBalance(referrer1.address)).to.equal(0);
    });

    it("reverts when there is nothing to claim", async function () {
      await expect(referralSystem.connect(referrer2).claimRewards())
        .to.be.revertedWithCustomError(referralSystem, "NoRewardsToClaim");
    });
  });

  describe("depositRewardPool", function () {
    it("pulls tokens into the pool and emits", async function () {
      const amount = ethers.parseEther("250");
      await rewardToken.mint(user1.address, amount);
      await rewardToken.connect(user1).approve(await referralSystem.getAddress(), amount);

      const before = await referralSystem.getRewardPoolBalance();
      await expect(referralSystem.connect(user1).depositRewardPool(amount))
        .to.emit(referralSystem, "RewardPoolDeposited")
        .withArgs(user1.address, amount);
      expect((await referralSystem.getRewardPoolBalance()) - before).to.equal(amount);
    });

    it("reverts on zero deposit", async function () {
      await expect(referralSystem.connect(user1).depositRewardPool(0))
        .to.be.revertedWithCustomError(referralSystem, "InvalidInput");
    });

    it("credits and reports the actually-received amount for a fee-on-transfer token", async function () {
      const Fee = await ethers.getContractFactory("FeeOnTransferERC20");
      const feeToken = await Fee.deploy();
      await feeToken.waitForDeployment();

      const ReferralSystem = await ethers.getContractFactory("ReferralSystem");
      const rs = await ReferralSystem.deploy(admin.address, rewarder.address, relayer.address, await feeToken.getAddress());
      await rs.waitForDeployment();

      const amount = ethers.parseEther("1000");
      const received = amount - (amount * 100n) / 10000n; // 1% fee burned on transfer
      await feeToken.mint(user1.address, amount);
      await feeToken.connect(user1).approve(await rs.getAddress(), amount);

      await expect(rs.connect(user1).depositRewardPool(amount))
        .to.emit(rs, "RewardPoolDeposited")
        .withArgs(user1.address, received);
      expect(await rs.getRewardPoolBalance()).to.equal(received);
    });
  });

  describe("Pausable", function () {
    it("blocks registration and allocation while paused but keeps claiming open", async function () {
      await referralSystem.connect(rewarder).allocateReward(referrer1.address, ethers.parseEther("50"));
      await referralSystem.connect(admin).pause();

      await expect(referralSystem.connect(user1).registerReferral(referrer1.address))
        .to.be.revertedWithCustomError(referralSystem, "EnforcedPause");
      await expect(referralSystem.connect(rewarder).allocateReward(referrer1.address, ethers.parseEther("1")))
        .to.be.revertedWithCustomError(referralSystem, "EnforcedPause");

      // Already-earned rewards remain claimable while paused.
      await expect(referralSystem.connect(referrer1).claimRewards())
        .to.emit(referralSystem, "RewardsClaimed")
        .withArgs(referrer1.address, ethers.parseEther("50"));

      await referralSystem.connect(admin).unpause();
      await expect(referralSystem.connect(user1).registerReferral(referrer1.address)).to.not.be.reverted;
    });
  });

  describe("setMaxBatchSize", function () {
    it("admin updates and emits", async function () {
      await expect(referralSystem.connect(admin).setMaxBatchSize(20))
        .to.emit(referralSystem, "MaxBatchSizeUpdated").withArgs(30, 20);
      expect(await referralSystem.getMaxBatchSize()).to.equal(20);
    });

    it("reverts for non-admin", async function () {
      await expect(referralSystem.connect(unauthorized).setMaxBatchSize(10)).to.be.reverted;
    });
  });
});
