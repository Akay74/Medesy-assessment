const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("ConsentSystem", function () {
  let consent;
  let admin, relayer, pauser, verifiedUser, user1, doctor, pharmacy, unauthorized;

  const PURPOSE_CONSULTATION = ethers.id("CONSULTATION");
  const PURPOSE_REFERRAL = ethers.id("REFERRAL");
  const SCOPE_MEDICAL_HISTORY = 1n << 0n;
  const SCOPE_LAB_RESULTS = 1n << 1n;
  const SCOPE_PRESCRIPTIONS = 1n << 2n;
  const NO_EXPIRY = 0;

  beforeEach(async function () {
    [admin, relayer, pauser, verifiedUser, user1, doctor, pharmacy, unauthorized] = await ethers.getSigners();

    const ConsentSystem = await ethers.getContractFactory("ConsentSystem");
    consent = await ConsentSystem.deploy(admin.address, relayer.address, pauser.address);
    await consent.waitForDeployment();

    await consent.connect(admin).grantRole(await consent.VERIFIED_ROLE(), verifiedUser.address);
  });

  describe("Deployment", function () {
    it("assigns constructor roles", async function () {
      expect(await consent.hasRole(await consent.ADMIN_ROLE(), admin.address)).to.be.true;
      expect(await consent.hasRole(await consent.RELAYER_ROLE(), relayer.address)).to.be.true;
      expect(await consent.hasRole(await consent.PAUSER_ROLE(), pauser.address)).to.be.true;
    });

    it("rejects zero constructor addresses", async function () {
      const ConsentSystem = await ethers.getContractFactory("ConsentSystem");
      await expect(ConsentSystem.deploy(ethers.ZeroAddress, relayer.address, pauser.address))
        .to.be.revertedWithCustomError(consent, "InvalidAddress");
    });

    it("supports the IConsentSystem interface via ERC-165", async function () {
      // XOR of all interface function selectors, computed from the ABI.
      const iface = new ethers.Interface([
        "function grantConsent(address,bytes32,uint256,uint64) returns (uint256)",
        "function withdrawConsent(uint256)",
        "function grantConsentFor(address,address,bytes32,uint256,uint64) returns (uint256)",
        "function withdrawConsentFor(address,uint256)",
        "function pause()",
        "function unpause()",
        "function isConsentActive(address,address,bytes32,uint256) view returns (bool)",
        "function getConsent(uint256) view returns ((address,uint64,address,uint64,uint64,bytes32,uint256))",
        "function getActiveConsentId(address,address,bytes32) view returns (uint256)",
        "function getConsentCount() view returns (uint256)",
        "function getUserConsentCount(address) view returns (uint256)",
      ]);
      let interfaceId = 0n;
      iface.forEachFunction((fn) => { interfaceId ^= BigInt(fn.selector); });
      const hex = "0x" + interfaceId.toString(16).padStart(8, "0");
      expect(await consent.supportsInterface(hex)).to.be.true;
    });
  });

  describe("grantConsent (self-service, VERIFIED_ROLE)", function () {
    it("grants and emits ConsentGranted with a 1-based id", async function () {
      await expect(
        consent.connect(verifiedUser).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY)
      )
        .to.emit(consent, "ConsentGranted")
        .withArgs(1, verifiedUser.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, 0);

      expect(await consent.getConsentCount()).to.equal(1);
      expect(await consent.getUserConsentCount(verifiedUser.address)).to.equal(1);
      expect(await consent.getActiveConsentId(verifiedUser.address, doctor.address, PURPOSE_CONSULTATION)).to.equal(1);
    });

    it("records the full consent struct", async function () {
      await consent.connect(verifiedUser).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY | SCOPE_LAB_RESULTS, NO_EXPIRY);
      const record = await consent.getConsent(1);
      expect(record.user).to.equal(verifiedUser.address);
      expect(record.recipient).to.equal(doctor.address);
      expect(record.purpose).to.equal(PURPOSE_CONSULTATION);
      expect(record.dataScopes).to.equal(SCOPE_MEDICAL_HISTORY | SCOPE_LAB_RESULTS);
      expect(record.grantedAt).to.be.gt(0);
      expect(record.expiresAt).to.equal(0);
      expect(record.withdrawnAt).to.equal(0);
    });

    it("reverts for non-VERIFIED callers", async function () {
      await expect(
        consent.connect(unauthorized).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY)
      ).to.be.revertedWithCustomError(consent, "AccessControlUnauthorizedAccount");
    });

    it("reverts on zero recipient, self-consent, zero purpose, zero scopes", async function () {
      const c = consent.connect(verifiedUser);
      await expect(c.grantConsent(ethers.ZeroAddress, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY))
        .to.be.revertedWithCustomError(consent, "InvalidAddress");
      await expect(c.grantConsent(verifiedUser.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY))
        .to.be.revertedWithCustomError(consent, "SelfConsent");
      await expect(c.grantConsent(doctor.address, ethers.ZeroHash, SCOPE_MEDICAL_HISTORY, NO_EXPIRY))
        .to.be.revertedWithCustomError(consent, "InvalidInput");
      await expect(c.grantConsent(doctor.address, PURPOSE_CONSULTATION, 0, NO_EXPIRY))
        .to.be.revertedWithCustomError(consent, "InvalidInput");
    });

    it("reverts on an expiry in the past", async function () {
      const past = (await time.latest()) - 10;
      await expect(
        consent.connect(verifiedUser).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, past)
      ).to.be.revertedWithCustomError(consent, "InvalidInput");
    });

    it("reverts while an active consent exists for the same triple", async function () {
      await consent.connect(verifiedUser).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY);
      await expect(
        consent.connect(verifiedUser).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_LAB_RESULTS, NO_EXPIRY)
      ).to.be.revertedWithCustomError(consent, "ConsentAlreadyActive");
    });

    it("allows the same user to consent to different recipients and purposes", async function () {
      const c = consent.connect(verifiedUser);
      await c.grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY);
      await c.grantConsent(pharmacy.address, PURPOSE_CONSULTATION, SCOPE_PRESCRIPTIONS, NO_EXPIRY);
      await c.grantConsent(doctor.address, PURPOSE_REFERRAL, SCOPE_MEDICAL_HISTORY, NO_EXPIRY);
      expect(await consent.getUserConsentCount(verifiedUser.address)).to.equal(3);
    });
  });

  describe("grantConsentFor (relayer on-behalf)", function () {
    it("attributes the consent to the user, not the relayer", async function () {
      await expect(
        consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY)
      )
        .to.emit(consent, "ConsentGranted")
        .withArgs(1, user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, 0);
      expect((await consent.getConsent(1)).user).to.equal(user1.address);
    });

    it("reverts for non-relayer callers and zero user", async function () {
      await expect(
        consent.connect(unauthorized).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY)
      ).to.be.revertedWithCustomError(consent, "AccessControlUnauthorizedAccount");
      await expect(
        consent.connect(relayer).grantConsentFor(ethers.ZeroAddress, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY)
      ).to.be.revertedWithCustomError(consent, "InvalidAddress");
    });
  });

  describe("isConsentActive", function () {
    beforeEach(async function () {
      await consent.connect(relayer).grantConsentFor(
        user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY | SCOPE_LAB_RESULTS, NO_EXPIRY
      );
    });

    it("is true for the exact granted scopes and any subset", async function () {
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY | SCOPE_LAB_RESULTS)).to.be.true;
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.true;
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_LAB_RESULTS)).to.be.true;
    });

    it("is false for any scope outside the grant (superset request)", async function () {
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_PRESCRIPTIONS)).to.be.false;
      expect(await consent.isConsentActive(
        user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY | SCOPE_PRESCRIPTIONS
      )).to.be.false;
    });

    it("is false for zero scopes, other recipients, other purposes, other users", async function () {
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, 0)).to.be.false;
      expect(await consent.isConsentActive(user1.address, pharmacy.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.false;
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_REFERRAL, SCOPE_MEDICAL_HISTORY)).to.be.false;
      expect(await consent.isConsentActive(unauthorized.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.false;
    });
  });

  describe("withdrawConsent", function () {
    beforeEach(async function () {
      await consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY);
    });

    it("owner withdraws; consent becomes inactive; record is stamped, not deleted", async function () {
      await expect(consent.connect(user1).withdrawConsent(1))
        .to.emit(consent, "ConsentWithdrawn")
        .withArgs(1, user1.address, doctor.address, PURPOSE_CONSULTATION);

      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.false;
      expect(await consent.getActiveConsentId(user1.address, doctor.address, PURPOSE_CONSULTATION)).to.equal(0);
      const record = await consent.getConsent(1);
      expect(record.withdrawnAt).to.be.gt(0);
      expect(record.user).to.equal(user1.address); // audit history preserved
    });

    it("relayer withdraws on behalf of the owner", async function () {
      await expect(consent.connect(relayer).withdrawConsentFor(user1.address, 1))
        .to.emit(consent, "ConsentWithdrawn");
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.false;
    });

    it("reverts for non-owners, unknown ids, double withdrawal, and relayer/user mismatch", async function () {
      await expect(consent.connect(unauthorized).withdrawConsent(1))
        .to.be.revertedWithCustomError(consent, "NotConsentOwner");
      await expect(consent.connect(user1).withdrawConsent(999))
        .to.be.revertedWithCustomError(consent, "ConsentNotFound");
      await expect(consent.connect(relayer).withdrawConsentFor(unauthorized.address, 1))
        .to.be.revertedWithCustomError(consent, "NotConsentOwner");

      await consent.connect(user1).withdrawConsent(1);
      await expect(consent.connect(user1).withdrawConsent(1))
        .to.be.revertedWithCustomError(consent, "ConsentNotActive");
    });

    it("supports re-grant after withdrawal as a new record (full audit trail)", async function () {
      await consent.connect(user1).withdrawConsent(1);
      await expect(
        consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_LAB_RESULTS, NO_EXPIRY)
      )
        .to.emit(consent, "ConsentGranted")
        .withArgs(2, user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_LAB_RESULTS, 0);

      // New grant is live with the new scopes; old record remains for audit.
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_LAB_RESULTS)).to.be.true;
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.false;
      expect((await consent.getConsent(1)).withdrawnAt).to.be.gt(0);
      expect(await consent.getConsentCount()).to.equal(2);
    });
  });

  describe("Expiry", function () {
    it("consent is active before expiry and inactive at/after it, with no transaction", async function () {
      const expiresAt = (await time.latest()) + 3600;
      await consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, expiresAt);

      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.true;

      await time.increaseTo(expiresAt);
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.false;
      expect(await consent.getActiveConsentId(user1.address, doctor.address, PURPOSE_CONSULTATION)).to.equal(0);
    });

    it("an expired consent cannot be withdrawn but can be re-granted over", async function () {
      const expiresAt = (await time.latest()) + 3600;
      await consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, expiresAt);
      await time.increaseTo(expiresAt + 1);

      await expect(consent.connect(user1).withdrawConsent(1))
        .to.be.revertedWithCustomError(consent, "ConsentNotActive");

      await consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY);
      expect(await consent.isConsentActive(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY)).to.be.true;
    });
  });

  describe("Pausable", function () {
    it("blocks granting while paused but keeps withdrawal open", async function () {
      await consent.connect(relayer).grantConsentFor(user1.address, doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY);
      await consent.connect(pauser).pause();

      await expect(
        consent.connect(relayer).grantConsentFor(user1.address, pharmacy.address, PURPOSE_CONSULTATION, SCOPE_PRESCRIPTIONS, NO_EXPIRY)
      ).to.be.revertedWithCustomError(consent, "EnforcedPause");
      await expect(
        consent.connect(verifiedUser).grantConsent(doctor.address, PURPOSE_CONSULTATION, SCOPE_MEDICAL_HISTORY, NO_EXPIRY)
      ).to.be.revertedWithCustomError(consent, "EnforcedPause");

      // Withdrawal must never be trapped by a pause.
      await expect(consent.connect(user1).withdrawConsent(1)).to.emit(consent, "ConsentWithdrawn");

      await consent.connect(pauser).unpause();
      await expect(
        consent.connect(relayer).grantConsentFor(user1.address, pharmacy.address, PURPOSE_CONSULTATION, SCOPE_PRESCRIPTIONS, NO_EXPIRY)
      ).to.emit(consent, "ConsentGranted");
    });

    it("only PAUSER_ROLE can pause/unpause", async function () {
      await expect(consent.connect(unauthorized).pause())
        .to.be.revertedWithCustomError(consent, "AccessControlUnauthorizedAccount");
    });
  });
});
