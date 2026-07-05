const { expect } = require("chai");
const { generateNonce } = require("../src/lib/hash");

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
