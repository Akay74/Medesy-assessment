const { expect } = require("chai");
const { generateNonce, hashAuditEvent } = require("../src/lib/hash");
const { SCOPES, scopeMask, purposeCode } = require("../src/lib/consent");
const { EARN_REASONS, REDEEM_REASONS, earnReasonCode, redeemReasonCode } = require("../src/lib/points");

/**
 * Dev-harness boundary validation. These tests never touch a network: the
 * 400 paths reject before any relayer call, and the 404 path fails on the
 * in-memory wallet lookup. Env is overridden with dummies before the app is
 * required so no real configuration is needed to run them.
 */
describe("Dev harness API validation", function () {
    let server;
    let baseUrl;

    before(function (done) {
        // Dummies set before require(): config.js reads process.env at load time.
        process.env.RELAYER_PRIVATE_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
        process.env.CONTRACT_ADDRESS = "0x0000000000000000000000000000000000000001";
        process.env.RPC_URL = "http://127.0.0.1:1"; // never contacted by these tests

        const app = require("../src/index");
        server = app.listen(0, () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            done();
        });
    });

    after(function (done) {
        server.close(done);
    });

    function postActivity(body) {
        return fetch(`${baseUrl}/activity`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
    }

    it("rejects an unknown activityType with 400 and lists the allowed types", async function () {
        const res = await postActivity({ userId: "u1", activityType: "TOTALLY_MADE_UP" });
        expect(res.status).to.equal(400);
        const body = await res.json();
        expect(body.error).to.include("TOTALLY_MADE_UP");
        expect(body.error).to.include("LOGIN");
        expect(body.error).to.include("APPOINTMENT_CREATED");
    });

    it("rejects a missing activityType with 400", async function () {
        const res = await postActivity({ userId: "u1" });
        expect(res.status).to.equal(400);
    });

    it("accepts a known activityType case-insensitively (passes validation, fails on unknown user)", async function () {
        const res = await postActivity({ userId: "no-such-user", activityType: "login" });
        expect(res.status).to.equal(404); // past the allowlist, stopped at wallet lookup
        const body = await res.json();
        expect(body.error).to.include("User not found");
    });

    it("rejects an unknown audit action with 400 and lists the allowed actions", async function () {
        const res = await fetch(`${baseUrl}/audit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actorId: "a1", action: "TOTALLY_MADE_UP", subjectId: "patient-1" }),
        });
        expect(res.status).to.equal(400);
        const body = await res.json();
        expect(body.error).to.include("TOTALLY_MADE_UP");
        expect(body.error).to.include("CARE_PLAN_UPDATED");
    });

    it("accepts a known audit action case-insensitively (passes validation, fails on unknown actor)", async function () {
        const res = await fetch(`${baseUrl}/audit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actorId: "no-such-actor", action: "care_plan_updated", subjectId: "patient-1" }),
        });
        expect(res.status).to.equal(404); // past the allowlist, stopped at wallet lookup
    });

    it("points endpoints return 503 when no CarePointsLedger is configured", async function () {
        const res = await fetch(`${baseUrl}/points/earn`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: "u1", amount: 100, reason: "MEDICATION_ADHERENCE" }),
        });
        expect(res.status).to.equal(503);
        const body = await res.json();
        expect(body.error).to.include("CARE_POINTS_CONTRACT_ADDRESS");
    });

    it("consent endpoints return 503 when no ConsentSystem is configured", async function () {
        const res = await fetch(`${baseUrl}/consent`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: "u1", recipient: "0x0000000000000000000000000000000000000001", purpose: "CONSULTATION", scopes: ["MEDICAL_HISTORY"] }),
        });
        expect(res.status).to.equal(503);
        const body = await res.json();
        expect(body.error).to.include("CONSENT_CONTRACT_ADDRESS");
    });
});

describe("Consent scope/purpose registry", function () {
    it("combines scope names into a bitmask", function () {
        expect(scopeMask(["MEDICAL_HISTORY"])).to.equal(1n);
        expect(scopeMask(["MEDICAL_HISTORY", "LAB_RESULTS"])).to.equal(3n);
        expect(scopeMask(Object.keys(SCOPES))).to.equal((1n << BigInt(Object.keys(SCOPES).length)) - 1n);
    });

    it("throws on unknown scope or purpose names, listing the allowed values", function () {
        expect(() => scopeMask(["NOT_A_SCOPE"])).to.throw(/Unknown scope 'NOT_A_SCOPE'.*MEDICAL_HISTORY/);
        expect(() => purposeCode("NOT_A_PURPOSE")).to.throw(/Unknown purpose 'NOT_A_PURPOSE'.*CONSULTATION/);
    });

    it("purpose codes are 32-byte keccak identifiers", function () {
        expect(purposeCode("CONSULTATION")).to.match(/^0x[0-9a-f]{64}$/);
    });
});

describe("Care Points reason registry", function () {
    it("resolves earn and redeem reasons to bytes32 keccak codes", function () {
        expect(earnReasonCode("MEDICATION_ADHERENCE")).to.match(/^0x[0-9a-f]{64}$/);
        expect(redeemReasonCode("CONSULTATION_DISCOUNT")).to.match(/^0x[0-9a-f]{64}$/);
    });

    it("covers both audiences: user care points and provider growth incentives", function () {
        expect(EARN_REASONS).to.include.keys("MEDICATION_ADHERENCE", "CARE_PLAN_COMPLETED");
        expect(EARN_REASONS).to.include.keys("PROVIDER_REFERRAL", "COMMUNITY_ONBOARDING");
        expect(REDEEM_REASONS).to.include.keys("CONSULTATION_DISCOUNT", "SERVICE_PAYMENT");
    });

    it("throws on unknown reasons, listing the allowed values", function () {
        expect(() => earnReasonCode("NOT_A_REASON")).to.throw(/Unknown earn reason 'NOT_A_REASON'.*MEDICATION_ADHERENCE/);
        expect(() => redeemReasonCode("NOT_A_REASON")).to.throw(/Unknown redeem reason 'NOT_A_REASON'.*CONSULTATION_DISCOUNT/);
    });

    it("keeps earn and redeem namespaces separate", function () {
        expect(() => earnReasonCode("CONSULTATION_DISCOUNT")).to.throw(/Unknown earn reason/);
        expect(() => redeemReasonCode("MEDICATION_ADHERENCE")).to.throw(/Unknown redeem reason/);
    });
});

describe("hashAuditEvent", function () {
    const base = {
        actor: "staff-7",
        action: "CARE_PLAN_UPDATED",
        subjectId: "patient-42",
        reason: "dosage adjustment",
        previousStateHash: "0xaaa",
        newStateHash: "0xbbb",
        timestamp: 1751700000000,
        nonce: "deadbeefdeadbeefdeadbeefdeadbeef",
    };

    it("is deterministic for identical payloads (verifiability)", function () {
        expect(hashAuditEvent({ ...base })).to.equal(hashAuditEvent({ ...base }));
    });

    it("changes when any field changes — including the state-chain hashes", function () {
        const h = hashAuditEvent(base);
        expect(hashAuditEvent({ ...base, actor: "staff-8" })).to.not.equal(h);
        expect(hashAuditEvent({ ...base, previousStateHash: "0xccc" })).to.not.equal(h);
        expect(hashAuditEvent({ ...base, newStateHash: "0xccc" })).to.not.equal(h);
        expect(hashAuditEvent({ ...base, reason: null })).to.not.equal(h);
    });

    it("returns a bytes32 hex hash", function () {
        expect(hashAuditEvent(base)).to.match(/^0x[0-9a-f]{64}$/);
    });
});

describe("generateNonce", function () {
    it("returns 32 lowercase hex characters (128 bits)", function () {
        const nonce = generateNonce();
        expect(nonce).to.match(/^[0-9a-f]{32}$/);
    });

    it("produces no duplicates across 10,000 draws", function () {
        const seen = new Set();
        for (let i = 0; i < 10_000; i++) {
            seen.add(generateNonce());
        }
        expect(seen.size).to.equal(10_000);
    });
});
