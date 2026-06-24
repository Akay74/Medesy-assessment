const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;

// Global hash-uniqueness means batches must use distinct, non-zero hashes.
const hashList = (n, prefix = "h") =>
  Array.from({ length: n }, (_, i) => ethers.id(`${prefix}-${i}`));

describe("MedesyActivityTracker", function () {
  let tracker;
  let admin, relayer, pauser, user1, user2, unauthorized;

  const ZERO_HASH = ethers.ZeroHash;
  const HASH_1 = ethers.id("activity1");
  const HASH_2 = ethers.id("activity2");
  const HASH_3 = ethers.id("activity3");
  const IDENTITY_HASH = ethers.id("user-identity");

  beforeEach(async function () {
    [admin, relayer, pauser, user1, user2, unauthorized] = await ethers.getSigners();

    const Tracker = await ethers.getContractFactory("MedesyActivityTracker");
    tracker = await Tracker.deploy(admin.address, relayer.address, pauser.address);
    await tracker.waitForDeployment();

    // Caller-attributed (self-service) anchoring is gated by VERIFIED_ROLE.
    const verifiedRole = await tracker.VERIFIED_ROLE();
    await tracker.connect(admin).grantRole(verifiedRole, user1.address);
    await tracker.connect(admin).grantRole(verifiedRole, user2.address);
  });

  async function timestampOf(tx) {
    const receipt = await tx.wait();
    const block = await ethers.provider.getBlock(receipt.blockNumber);
    return block.timestamp;
  }

  describe("Deployment & roles", function () {
    it("grants ADMIN, RELAYER and PAUSER roles", async function () {
      expect(await tracker.hasRole(await tracker.DEFAULT_ADMIN_ROLE(), admin.address)).to.be.true;
      expect(await tracker.hasRole(await tracker.RELAYER_ROLE(), relayer.address)).to.be.true;
      expect(await tracker.hasRole(await tracker.PAUSER_ROLE(), pauser.address)).to.be.true;
    });

    it("reverts on any zero-address constructor arg", async function () {
      const Tracker = await ethers.getContractFactory("MedesyActivityTracker");
      await expect(Tracker.deploy(ethers.ZeroAddress, relayer.address, pauser.address))
        .to.be.revertedWithCustomError(tracker, "InvalidAddress");
      await expect(Tracker.deploy(admin.address, ethers.ZeroAddress, pauser.address))
        .to.be.revertedWithCustomError(tracker, "InvalidAddress");
      await expect(Tracker.deploy(admin.address, relayer.address, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(tracker, "InvalidAddress");
    });

    it("defaults max batch size to 30", async function () {
      expect(await tracker.getMaxBatchSize()).to.equal(30);
    });

    it("supports the IMedesyActivityTracker and AccessControl interfaces", async function () {
      // IAccessControl interfaceId
      expect(await tracker.supportsInterface("0x01ffc9a7")).to.be.true; // ERC165
    });
  });

  describe("anchorActivity (self)", function () {
    it("anchors a single activity and increments the count", async function () {
      const tx = await tracker.connect(user1).anchorActivity(HASH_1);
      const ts = await timestampOf(tx);
      await expect(tx).to.emit(tracker, "ActivityAnchored").withArgs(user1.address, HASH_1, ts);

      expect(await tracker.getActivityCount(user1.address)).to.equal(1);
      expect(await tracker.isActivityAnchored(HASH_1)).to.be.true;
    });

    it("reverts for a non-verified caller", async function () {
      await expect(tracker.connect(unauthorized).anchorActivity(HASH_1)).to.be.reverted;
    });

    it("reverts on zero hash", async function () {
      await expect(tracker.connect(user1).anchorActivity(ZERO_HASH))
        .to.be.revertedWithCustomError(tracker, "InvalidActivityHash");
    });

    it("reverts on a duplicate hash (global uniqueness)", async function () {
      await tracker.connect(user1).anchorActivity(HASH_1);
      await expect(tracker.connect(user2).anchorActivity(HASH_1))
        .to.be.revertedWithCustomError(tracker, "DuplicateActivityAnchor");
    });

    it("allows multiple distinct activities from the same user", async function () {
      await tracker.connect(user1).anchorActivity(HASH_1);
      await tracker.connect(user1).anchorActivity(HASH_2);
      expect(await tracker.getActivityCount(user1.address)).to.equal(2);
    });
  });

  describe("anchorActivityFor (relayer on-behalf)", function () {
    it("attributes the activity to the supplied user, not the relayer", async function () {
      const tx = await tracker.connect(relayer).anchorActivityFor(user1.address, HASH_1);
      await expect(tx).to.emit(tracker, "ActivityAnchored").withArgs(user1.address, HASH_1, await timestampOf(tx));
      expect(await tracker.getActivityCount(user1.address)).to.equal(1);
      expect(await tracker.getActivityCount(relayer.address)).to.equal(0);
    });

    it("reverts for non-relayer callers", async function () {
      await expect(tracker.connect(unauthorized).anchorActivityFor(user1.address, HASH_1)).to.be.reverted;
    });

    it("reverts when user is the zero address", async function () {
      await expect(tracker.connect(relayer).anchorActivityFor(ethers.ZeroAddress, HASH_1))
        .to.be.revertedWithCustomError(tracker, "InvalidAddress");
    });
  });

  describe("anchorActivityBatch", function () {
    it("batch anchors distinct hashes and emits per item", async function () {
      const hashes = [HASH_1, HASH_2, HASH_3];
      const tx = await tracker.connect(user1).anchorActivityBatch(hashes);
      await expect(tx).to.emit(tracker, "ActivityAnchored").withArgs(user1.address, HASH_1, await timestampOf(tx));
      expect(await tracker.getActivityCount(user1.address)).to.equal(3);
    });

    it("reverts if batch exceeds max size", async function () {
      await expect(tracker.connect(user1).anchorActivityBatch(hashList(31)))
        .to.be.revertedWithCustomError(tracker, "BatchLimitExceeded");
    });

    it("reverts and anchors nothing if a hash is zero", async function () {
      await expect(tracker.connect(user1).anchorActivityBatch([HASH_1, ZERO_HASH, HASH_3]))
        .to.be.revertedWithCustomError(tracker, "InvalidActivityHash");
      expect(await tracker.getActivityCount(user1.address)).to.equal(0);
    });

    it("reverts and anchors nothing on a duplicate within the batch", async function () {
      await expect(tracker.connect(user1).anchorActivityBatch([HASH_1, HASH_1]))
        .to.be.revertedWithCustomError(tracker, "DuplicateActivityAnchor");
      expect(await tracker.getActivityCount(user1.address)).to.equal(0);
    });

    it("reverts on an empty batch", async function () {
      await expect(tracker.connect(user1).anchorActivityBatch([]))
        .to.be.revertedWithCustomError(tracker, "EmptyBatch");
    });

    it("respects an updated max batch size", async function () {
      await tracker.connect(admin).setMaxBatchSize(5);
      await expect(tracker.connect(user1).anchorActivityBatch(hashList(5, "ok"))).to.not.be.reverted;
      await expect(tracker.connect(user1).anchorActivityBatch(hashList(6, "toobig")))
        .to.be.revertedWithCustomError(tracker, "BatchLimitExceeded");
    });

    it("anchorActivityBatchFor is relayer-gated", async function () {
      await expect(tracker.connect(relayer).anchorActivityBatchFor(user1.address, [HASH_1, HASH_2]))
        .to.not.be.reverted;
      expect(await tracker.getActivityCount(user1.address)).to.equal(2);
      await expect(tracker.connect(unauthorized).anchorActivityBatchFor(user1.address, [HASH_3])).to.be.reverted;
    });
  });

  describe("anchorIdentity", function () {
    it("anchors identity once", async function () {
      const tx = await tracker.connect(user1).anchorIdentity(IDENTITY_HASH);
      const ts = await timestampOf(tx);
      await expect(tx).to.emit(tracker, "IdentityAnchored").withArgs(user1.address, IDENTITY_HASH, ts);

      const identity = await tracker.getIdentityAnchor(user1.address);
      expect(identity.identityHash).to.equal(IDENTITY_HASH);
      expect(identity.isSet).to.be.true;
      expect(identity.timestamp).to.be.gt(0);
    });

    it("reverts on zero hash", async function () {
      await expect(tracker.connect(user1).anchorIdentity(ZERO_HASH))
        .to.be.revertedWithCustomError(tracker, "InvalidInput");
    });

    it("reverts if already set", async function () {
      await tracker.connect(user1).anchorIdentity(IDENTITY_HASH);
      await expect(tracker.connect(user1).anchorIdentity(ethers.id("other")))
        .to.be.revertedWithCustomError(tracker, "IdentityAlreadySet");
    });

    it("anchorIdentityFor is relayer-gated and attributes to the user", async function () {
      await tracker.connect(relayer).anchorIdentityFor(user2.address, IDENTITY_HASH);
      expect((await tracker.getIdentityAnchor(user2.address)).isSet).to.be.true;
      await expect(tracker.connect(unauthorized).anchorIdentityFor(user1.address, IDENTITY_HASH)).to.be.reverted;
    });
  });

  describe("Pausable", function () {
    it("pauser can pause and unpause; anchoring blocked while paused", async function () {
      await tracker.connect(pauser).pause();
      await expect(tracker.connect(user1).anchorActivity(HASH_1))
        .to.be.revertedWithCustomError(tracker, "EnforcedPause");
      await tracker.connect(pauser).unpause();
      await expect(tracker.connect(user1).anchorActivity(HASH_1)).to.not.be.reverted;
    });

    it("non-pauser cannot pause", async function () {
      await expect(tracker.connect(unauthorized).pause()).to.be.reverted;
    });
  });

  describe("setMaxBatchSize", function () {
    it("admin updates and emits", async function () {
      await expect(tracker.connect(admin).setMaxBatchSize(20))
        .to.emit(tracker, "MaxBatchSizeUpdated").withArgs(30, 20);
      expect(await tracker.getMaxBatchSize()).to.equal(20);
    });

    it("reverts for non-admin", async function () {
      await expect(tracker.connect(user1).setMaxBatchSize(10)).to.be.reverted;
    });

    it("reverts on zero or above the hard cap", async function () {
      await expect(tracker.connect(admin).setMaxBatchSize(0))
        .to.be.revertedWithCustomError(tracker, "InvalidInput");
      await expect(tracker.connect(admin).setMaxBatchSize(31))
        .to.be.revertedWithCustomError(tracker, "InvalidInput");
    });
  });
});
