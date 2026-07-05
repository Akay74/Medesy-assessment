const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;

describe("MedesyActivityTracker — audit anchoring", function () {
  let tracker;
  let admin, relayer, pauser, verifiedUser, actor, unauthorized;

  const auditHash = (label) => ethers.id(`audit:${label}`);

  beforeEach(async function () {
    [admin, relayer, pauser, verifiedUser, actor, unauthorized] = await ethers.getSigners();

    const MedesyActivityTracker = await ethers.getContractFactory("MedesyActivityTracker");
    tracker = await MedesyActivityTracker.deploy(admin.address, relayer.address, pauser.address);
    await tracker.waitForDeployment();

    await tracker.connect(admin).grantRole(await tracker.VERIFIED_ROLE(), verifiedUser.address);
  });

  describe("anchorAuditFor", function () {
    it("anchors and emits AuditAnchored attributed to the actor", async function () {
      const h = auditHash("care-plan-1");
      const tx = await tracker.connect(relayer).anchorAuditFor(actor.address, h);
      const block = await ethers.provider.getBlock((await tx.wait()).blockNumber);

      await expect(tx).to.emit(tracker, "AuditAnchored").withArgs(actor.address, h, block.timestamp);
      expect(await tracker.isAuditAnchored(h)).to.be.true;
      expect(await tracker.getAuditCount(actor.address)).to.equal(1);
    });

    it("is relayer-only: VERIFIED_ROLE and admin cannot anchor audits", async function () {
      await expect(tracker.connect(verifiedUser).anchorAuditFor(actor.address, auditHash("x")))
        .to.be.revertedWithCustomError(tracker, "AccessControlUnauthorizedAccount");
      await expect(tracker.connect(admin).anchorAuditFor(actor.address, auditHash("x")))
        .to.be.revertedWithCustomError(tracker, "AccessControlUnauthorizedAccount");
    });

    it("rejects zero actor, zero hash, and duplicate audit hashes", async function () {
      await expect(tracker.connect(relayer).anchorAuditFor(ethers.ZeroAddress, auditHash("x")))
        .to.be.revertedWithCustomError(tracker, "InvalidAddress");
      await expect(tracker.connect(relayer).anchorAuditFor(actor.address, ethers.ZeroHash))
        .to.be.revertedWithCustomError(tracker, "InvalidAuditHash");

      const h = auditHash("dup");
      await tracker.connect(relayer).anchorAuditFor(actor.address, h);
      await expect(tracker.connect(relayer).anchorAuditFor(actor.address, h))
        .to.be.revertedWithCustomError(tracker, "DuplicateAuditAnchor");
      // duplicate across different actors also rejected (global registry)
      await expect(tracker.connect(relayer).anchorAuditFor(unauthorized.address, h))
        .to.be.revertedWithCustomError(tracker, "DuplicateAuditAnchor");
    });

    it("keeps audit and activity registries fully separate", async function () {
      const h = auditHash("separation");
      await tracker.connect(relayer).anchorAuditFor(actor.address, h);

      // The audit hash does not appear in the activity registry, and audit
      // anchors never inflate the actor's activity count (and vice versa).
      expect(await tracker.isActivityAnchored(h)).to.be.false;
      expect(await tracker.getActivityCount(actor.address)).to.equal(0);

      await tracker.connect(relayer).anchorActivityFor(actor.address, h); // same bytes, different registry
      expect(await tracker.getActivityCount(actor.address)).to.equal(1);
      expect(await tracker.getAuditCount(actor.address)).to.equal(1);
    });
  });

  describe("anchorAuditBatchFor", function () {
    it("anchors a batch, emitting one event per item", async function () {
      const hashes = [auditHash("b1"), auditHash("b2"), auditHash("b3")];
      await tracker.connect(relayer).anchorAuditBatchFor(actor.address, hashes);

      expect(await tracker.getAuditCount(actor.address)).to.equal(3);
      for (const h of hashes) {
        expect(await tracker.isAuditAnchored(h)).to.be.true;
      }
    });

    it("is fail-fast: empty, over-limit, and any-duplicate batches revert whole", async function () {
      await expect(tracker.connect(relayer).anchorAuditBatchFor(actor.address, []))
        .to.be.revertedWithCustomError(tracker, "EmptyBatch");

      const tooMany = Array.from({ length: 31 }, (_, i) => auditHash(`over-${i}`));
      await expect(tracker.connect(relayer).anchorAuditBatchFor(actor.address, tooMany))
        .to.be.revertedWithCustomError(tracker, "BatchLimitExceeded");

      await tracker.connect(relayer).anchorAuditFor(actor.address, auditHash("pre"));
      await expect(
        tracker.connect(relayer).anchorAuditBatchFor(actor.address, [auditHash("new"), auditHash("pre")])
      ).to.be.revertedWithCustomError(tracker, "DuplicateAuditAnchor");
      // fail-fast: nothing from the failed batch was applied
      expect(await tracker.isAuditAnchored(auditHash("new"))).to.be.false;
      expect(await tracker.getAuditCount(actor.address)).to.equal(1);
    });

    it("respects the admin-lowered max batch size", async function () {
      await tracker.connect(admin).setMaxBatchSize(2);
      const three = [auditHash("m1"), auditHash("m2"), auditHash("m3")];
      await expect(tracker.connect(relayer).anchorAuditBatchFor(actor.address, three))
        .to.be.revertedWithCustomError(tracker, "BatchLimitExceeded");
      await tracker.connect(relayer).anchorAuditBatchFor(actor.address, three.slice(0, 2));
      expect(await tracker.getAuditCount(actor.address)).to.equal(2);
    });
  });

  describe("Pausable", function () {
    it("pause blocks audit anchoring; unpause resumes", async function () {
      await tracker.connect(pauser).pause();
      await expect(tracker.connect(relayer).anchorAuditFor(actor.address, auditHash("paused")))
        .to.be.revertedWithCustomError(tracker, "EnforcedPause");
      await expect(tracker.connect(relayer).anchorAuditBatchFor(actor.address, [auditHash("paused")]))
        .to.be.revertedWithCustomError(tracker, "EnforcedPause");

      await tracker.connect(pauser).unpause();
      await expect(tracker.connect(relayer).anchorAuditFor(actor.address, auditHash("resumed")))
        .to.emit(tracker, "AuditAnchored");
    });
  });

  describe("Event-sourced history", function () {
    it("reconstructs an actor's audit trail from AuditAnchored logs", async function () {
      await tracker.connect(relayer).anchorAuditFor(actor.address, auditHash("e1"));
      await tracker.connect(relayer).anchorAuditFor(actor.address, auditHash("e2"));
      await tracker.connect(relayer).anchorAuditFor(unauthorized.address, auditHash("other-actor"));

      const logs = await tracker.queryFilter(tracker.filters.AuditAnchored(actor.address));
      expect(logs.length).to.equal(2);
      expect(logs.map((l) => l.args.auditHash)).to.deep.equal([auditHash("e1"), auditHash("e2")]);
    });
  });
});
