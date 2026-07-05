// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../contracts/CarePointsLedger.sol";

/**
 * Echidna property harness for CarePointsLedger:
 *   echidna test/CarePointsLedger.t.sol --contract TestCarePointsLedger --config echidna.yaml
 * Echidna also calls the public earn/redeem entrypoints directly (this contract
 * holds every role), randomly mutating ledger state between property checks.
 */
contract TestCarePointsLedger is CarePointsLedger {
    uint256 private _seed;
    address[3] private _accounts;

    // Grant all roles to this test contract so it can exercise every path.
    constructor() CarePointsLedger(address(this), address(this), address(this)) {
        _grantRole(VERIFIED_ROLE, address(this));
        _accounts = [address(this), address(0xA11CE), address(0xB0B)];
    }

    // Fuzz entrypoint: earn a bounded amount for one of the tracked accounts.
    function fuzzEarn(uint256 accountIndex, uint256 amount, bytes32 reason) public {
        if (reason == bytes32(0)) reason = bytes32(uint256(1));
        try this.earnPoints(_accounts[accountIndex % 3], (amount % 1e18) + 1, reason) {} catch {}
    }

    // Fuzz entrypoint: redeem a (possibly overdrawing) amount for a tracked account.
    function fuzzRedeem(uint256 accountIndex, uint256 amount, bytes32 reason) public {
        if (reason == bytes32(0)) reason = bytes32(uint256(1));
        try this.redeemPointsFor(_accounts[accountIndex % 3], (amount % 1e18) + 1, reason) {} catch {}
    }

    // Property: the ledger invariant holds for every tracked account —
    // balance == totalEarned - totalRedeemed, and redeemed never exceeds earned.
    function echidna_balance_equals_earned_minus_redeemed() public view returns (bool) {
        for (uint256 i = 0; i < 3; i++) {
            address a = _accounts[i];
            uint256 earned = this.getTotalEarned(a);
            uint256 redeemed = this.getTotalRedeemed(a);
            if (redeemed > earned) return false;
            if (this.getPointsBalance(a) != earned - redeemed) return false;
        }
        return true;
    }

    // Property: an overdraw always reverts and changes nothing.
    function echidna_overdraw_always_rejected() public returns (bool) {
        _seed++;
        address a = _accounts[_seed % 3];
        uint256 balance = this.getPointsBalance(a);
        try this.redeemPointsFor(a, balance + 1, bytes32(uint256(1))) {
            return false; // overdraw must never succeed
        } catch {
            return this.getPointsBalance(a) == balance;
        }
    }

    // Property: lifetime counters are monotonic — earning strictly increases
    // totalEarned and never touches totalRedeemed.
    function echidna_earn_is_append_only() public returns (bool) {
        _seed++;
        address a = _accounts[_seed % 3];
        uint256 earnedBefore = this.getTotalEarned(a);
        uint256 redeemedBefore = this.getTotalRedeemed(a);
        this.earnPoints(a, 1 + (_seed % 100), bytes32(uint256(1)));
        return
            this.getTotalEarned(a) > earnedBefore &&
            this.getTotalRedeemed(a) == redeemedBefore;
    }
}
