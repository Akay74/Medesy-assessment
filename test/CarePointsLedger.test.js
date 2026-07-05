const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;

describe("CarePointsLedger", function () {
  let ledger;
  let admin, rewarder, relayer, verifiedUser, user1, provider1, unauthorized;

  const REASON_ADHERENCE = ethers.id("MEDICATION_ADHERENCE");
  const REASON_FOLLOW_UP = ethers.id("FOLLOW_UP_COMPLETED");
  const REASON_PROVIDER_REFERRAL = ethers.id("PROVIDER_REFERRAL");
  const REASON_CONSULTATION_DISCOUNT = ethers.id("CONSULTATION_DISCOUNT");

  beforeEach(async function () {
    [admin, rewarder, relayer, verifiedUser, user1, provider1, unauthorized] = await ethers.getSigners();

    const CarePointsLedger = await ethers.getContractFactory("CarePointsLedger");
    ledger = await CarePointsLedger.deploy(admin.address, rewarder.address, relayer.address);
    await ledger.waitForDeployment();

    await ledger.connect(admin).grantRole(await ledger.VERIFIED_ROLE(), verifiedUser.address);
  });

  describe("Deployment", function () {
    it("assigns constructor roles (admin also gets PAUSER_ROLE)", async function () {
      expect(await ledger.hasRole(await ledger.ADMIN_ROLE(), admin.address)).to.be.true;
      expect(await ledger.hasRole(await ledger.PAUSER_ROLE(), admin.address)).to.be.true;
      expect(await ledger.hasRole(await ledger.REWARD_ROLE(), rewarder.address)).to.be.true;
      expect(await ledger.hasRole(await ledger.RELAYER_ROLE(), relayer.address)).to.be.true;
    });

    it("rejects zero constructor addresses", async function () {
      const CarePointsLedger = await ethers.getContractFactory("CarePointsLedger");
      await expect(CarePointsLedger.deploy(ethers.ZeroAddress, rewarder.address, relayer.address))
        .to.be.revertedWithCustomError(ledger, "InvalidAddress");
    });

    it("starts with the hard-cap batch size", async function () {
      expect(await ledger.getMaxBatchSize()).to.equal(30);
    });
  });

  describe("earnPoints (REWARD_ROLE)", function () {
    it("credits points and emits PointsEarned with the running balance", async function () {
      await expect(ledger.connect(rewarder).earnPoints(user1.address, 500, REASON_ADHERENCE))
        .to.emit(ledger, "PointsEarned")
        .withArgs(user1.address, 500, REASON_ADHERENCE, 500);
      await expect(ledger.connect(rewarder).earnPoints(user1.address, 100, REASON_FOLLOW_UP))
        .to.emit(ledger, "PointsEarned")
        .withArgs(user1.address, 100, REASON_FOLLOW_UP, 600);

      expect(await ledger.getPointsBalance(user1.address)).to.equal(600);
      expect(await ledger.getTotalEarned(user1.address)).to.equal(600);
      expect(await ledger.getTotalRedeemed(user1.address)).to.equal(0);
    });

    it("serves providers through the same ledger with provider reason codes", async function () {
      await expect(ledger.connect(rewarder).earnPoints(provider1.address, 1000, REASON_PROVIDER_REFERRAL))
        .to.emit(ledger, "PointsEarned")
        .withArgs(provider1.address, 1000, REASON_PROVIDER_REFERRAL, 1000);
    });

    it("reverts for non-REWARD callers, zero account, zero amount, zero reason", async function () {
      await expect(ledger.connect(unauthorized).earnPoints(user1.address, 100, REASON_ADHERENCE))
        .to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
      await expect(ledger.connect(relayer).earnPoints(user1.address, 100, REASON_ADHERENCE))
        .to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
      await expect(ledger.connect(rewarder).earnPoints(ethers.ZeroAddress, 100, REASON_ADHERENCE))
        .to.be.revertedWithCustomError(ledger, "InvalidAddress");
      await expect(ledger.connect(rewarder).earnPoints(user1.address, 0, REASON_ADHERENCE))
        .to.be.revertedWithCustomError(ledger, "InvalidInput");
      await expect(ledger.connect(rewarder).earnPoints(user1.address, 100, ethers.ZeroHash))
        .to.be.revertedWithCustomError(ledger, "InvalidInput");
    });
  });

  describe("batchEarnPoints", function () {
    it("credits multiple accounts with per-item reasons", async function () {
      await ledger.connect(rewarder).batchEarnPoints(
        [user1.address, provider1.address],
        [500, 1000],
        [REASON_ADHERENCE, REASON_PROVIDER_REFERRAL]
      );
      expect(await ledger.getPointsBalance(user1.address)).to.equal(500);
      expect(await ledger.getPointsBalance(provider1.address)).to.equal(1000);
    });

    it("is fail-fast: empty, over-limit, parity mismatch, and any zero item revert whole", async function () {
      await expect(ledger.connect(rewarder).batchEarnPoints([], [], []))
        .to.be.revertedWithCustomError(ledger, "EmptyBatch");

      const many = Array.from({ length: 31 }, () => user1.address);
      await expect(
        ledger.connect(rewarder).batchEarnPoints(many, many.map(() => 1), many.map(() => REASON_ADHERENCE))
      ).to.be.revertedWithCustomError(ledger, "BatchLimitExceeded");

      await expect(
        ledger.connect(rewarder).batchEarnPoints([user1.address], [1, 2], [REASON_ADHERENCE])
      ).to.be.revertedWithCustomError(ledger, "NoArrayParity");
      await expect(
        ledger.connect(rewarder).batchEarnPoints([user1.address], [1], [REASON_ADHERENCE, REASON_FOLLOW_UP])
      ).to.be.revertedWithCustomError(ledger, "NoArrayParity");

      await expect(
        ledger.connect(rewarder).batchEarnPoints(
          [user1.address, provider1.address],
          [100, 0],
          [REASON_ADHERENCE, REASON_PROVIDER_REFERRAL]
        )
      ).to.be.revertedWithCustomError(ledger, "InvalidInput");
      // fail-fast: nothing from the failed batch applied
      expect(await ledger.getPointsBalance(user1.address)).to.equal(0);
    });

    it("respects the admin-lowered max batch size", async function () {
      await ledger.connect(admin).setMaxBatchSize(1);
      await expect(
        ledger.connect(rewarder).batchEarnPoints(
          [user1.address, provider1.address], [1, 1], [REASON_ADHERENCE, REASON_ADHERENCE]
        )
      ).to.be.revertedWithCustomError(ledger, "BatchLimitExceeded");
    });
  });

  describe("Redemption", function () {
    beforeEach(async function () {
      await ledger.connect(rewarder).earnPoints(user1.address, 500, REASON_ADHERENCE);
      await ledger.connect(rewarder).earnPoints(verifiedUser.address, 300, REASON_ADHERENCE);
    });

    it("relayer redeems on behalf of an account; balance and lifetime totals update", async function () {
      await expect(ledger.connect(relayer).redeemPointsFor(user1.address, 200, REASON_CONSULTATION_DISCOUNT))
        .to.emit(ledger, "PointsRedeemed")
        .withArgs(user1.address, 200, REASON_CONSULTATION_DISCOUNT, 300);

      expect(await ledger.getPointsBalance(user1.address)).to.equal(300);
      expect(await ledger.getTotalEarned(user1.address)).to.equal(500);
      expect(await ledger.getTotalRedeemed(user1.address)).to.equal(200);
    });

    it("verified users self-redeem their own points only", async function () {
      await expect(ledger.connect(verifiedUser).redeemPoints(300, REASON_CONSULTATION_DISCOUNT))
        .to.emit(ledger, "PointsRedeemed")
        .withArgs(verifiedUser.address, 300, REASON_CONSULTATION_DISCOUNT, 0);
      await expect(ledger.connect(unauthorized).redeemPoints(1, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
    });

    it("reverts on overdraw — balance can never go negative", async function () {
      await expect(ledger.connect(relayer).redeemPointsFor(user1.address, 501, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "InsufficientPoints");
      await expect(ledger.connect(relayer).redeemPointsFor(unauthorized.address, 1, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "InsufficientPoints");
    });

    it("reverts on zero amount, zero reason, zero account, and non-relayer callers", async function () {
      await expect(ledger.connect(relayer).redeemPointsFor(user1.address, 0, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "InvalidInput");
      await expect(ledger.connect(relayer).redeemPointsFor(user1.address, 100, ethers.ZeroHash))
        .to.be.revertedWithCustomError(ledger, "InvalidInput");
      await expect(ledger.connect(relayer).redeemPointsFor(ethers.ZeroAddress, 100, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "InvalidAddress");
      await expect(ledger.connect(rewarder).redeemPointsFor(user1.address, 100, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
    });

    it("maintains the invariant balance == totalEarned - totalRedeemed across a lifecycle", async function () {
      await ledger.connect(relayer).redeemPointsFor(user1.address, 150, REASON_CONSULTATION_DISCOUNT);
      await ledger.connect(rewarder).earnPoints(user1.address, 50, REASON_FOLLOW_UP);
      await ledger.connect(relayer).redeemPointsFor(user1.address, 400, REASON_CONSULTATION_DISCOUNT);

      const balance = await ledger.getPointsBalance(user1.address);
      const earned = await ledger.getTotalEarned(user1.address);
      const redeemed = await ledger.getTotalRedeemed(user1.address);
      expect(balance).to.equal(earned - redeemed);
      expect(balance).to.equal(0);
      expect(earned).to.equal(550);
      expect(redeemed).to.equal(550);
    });
  });

  describe("No clawback", function () {
    it("exposes no function that reduces a balance other than redemption", async function () {
      // Interface-level assertion: every state-changing function is one of the
      // known set — nothing resembling an admin deduction/burn/adjust exists.
      const fragments = ledger.interface.fragments
        .filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability))
        .map((f) => f.name)
        .sort();
      expect(fragments).to.deep.equal([
        "batchEarnPoints", "earnPoints", "grantRole", "pause",
        "redeemPoints", "redeemPointsFor", "renounceRole", "revokeRole",
        "setMaxBatchSize", "unpause",
      ]);
    });
  });

  describe("Pausable", function () {
    it("pause blocks BOTH earning and redemption (fraud containment; no clawback exists)", async function () {
      await ledger.connect(rewarder).earnPoints(user1.address, 100, REASON_ADHERENCE);
      await ledger.connect(admin).pause();

      await expect(ledger.connect(rewarder).earnPoints(user1.address, 1, REASON_ADHERENCE))
        .to.be.revertedWithCustomError(ledger, "EnforcedPause");
      await expect(ledger.connect(rewarder).batchEarnPoints([user1.address], [1], [REASON_ADHERENCE]))
        .to.be.revertedWithCustomError(ledger, "EnforcedPause");
      await expect(ledger.connect(relayer).redeemPointsFor(user1.address, 1, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "EnforcedPause");
      await expect(ledger.connect(verifiedUser).redeemPoints(1, REASON_CONSULTATION_DISCOUNT))
        .to.be.revertedWithCustomError(ledger, "EnforcedPause"); // self-service redemption frozen too

      await ledger.connect(admin).unpause();
      await expect(ledger.connect(relayer).redeemPointsFor(user1.address, 1, REASON_CONSULTATION_DISCOUNT))
        .to.emit(ledger, "PointsRedeemed");
    });

    it("only PAUSER_ROLE can pause", async function () {
      await expect(ledger.connect(unauthorized).pause())
        .to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
    });
  });

  describe("setMaxBatchSize", function () {
    it("admin updates within the hard cap and emits", async function () {
      await expect(ledger.connect(admin).setMaxBatchSize(10))
        .to.emit(ledger, "MaxBatchSizeUpdated").withArgs(30, 10);
      await expect(ledger.connect(admin).setMaxBatchSize(0))
        .to.be.revertedWithCustomError(ledger, "InvalidInput");
      await expect(ledger.connect(admin).setMaxBatchSize(31))
        .to.be.revertedWithCustomError(ledger, "InvalidInput");
      await expect(ledger.connect(unauthorized).setMaxBatchSize(10))
        .to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
    });
  });

  describe("ERC-165", function () {
    it("supports the ICarePointsLedger interface", async function () {
      const iface = new ethers.Interface([
        "function earnPoints(address,uint256,bytes32)",
        "function batchEarnPoints(address[],uint256[],bytes32[])",
        "function redeemPoints(uint256,bytes32)",
        "function redeemPointsFor(address,uint256,bytes32)",
        "function pause()",
        "function unpause()",
        "function setMaxBatchSize(uint256)",
        "function getPointsBalance(address) view returns (uint256)",
        "function getTotalEarned(address) view returns (uint256)",
        "function getTotalRedeemed(address) view returns (uint256)",
        "function getMaxBatchSize() view returns (uint256)",
      ]);
      let interfaceId = 0n;
      iface.forEachFunction((fn) => { interfaceId ^= BigInt(fn.selector); });
      const hex = "0x" + interfaceId.toString(16).padStart(8, "0");
      expect(await ledger.supportsInterface(hex)).to.be.true;
    });
  });
});
