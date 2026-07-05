// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../contracts/ConsentSystem.sol";
import "../contracts/structs.sol";

/**
 * Echidna property harness for ConsentSystem:
 *   echidna test/ConsentSystem.t.sol --contract TestConsentSystem --config echidna.yaml
 * Echidna also calls the public grant/withdraw entrypoints (this contract holds
 * every role), randomly mutating consent state between property checks.
 */
contract TestConsentSystem is ConsentSystem {
    uint256 private _seed;
    uint256[] private _grantedIds;

    // Grant all roles to this test contract so it can exercise every path.
    constructor() ConsentSystem(address(this), address(this), address(this)) {
        _grantRole(VERIFIED_ROLE, address(this));
    }

    // Fuzz entrypoint: grant consents with fuzzer-chosen parameters, tracking ids.
    function fuzzGrant(address recipient, bytes32 purpose, uint256 scopes, uint64 expiresAt) public {
        try this.grantConsentFor(address(this), recipient, purpose, scopes, expiresAt) returns (uint256 id) {
            _grantedIds.push(id);
        } catch {}
    }

    // Fuzz entrypoint: withdraw a previously granted consent.
    function fuzzWithdraw(uint256 index) public {
        if (_grantedIds.length == 0) return;
        try this.withdrawConsent(_grantedIds[index % _grantedIds.length]) {} catch {}
    }

    // Property: a withdrawn or expired consent is never reported active, and an
    // active one always satisfies the subset rule for its own scopes.
    function echidna_inactive_never_reported_active() public view returns (bool) {
        for (uint256 i = 0; i < _grantedIds.length; i++) {
            SharedStructs.ConsentRecord memory r = this.getConsent(_grantedIds[i]);
            bool reported = this.isConsentActive(r.user, r.recipient, r.purpose, r.dataScopes);
            bool shouldBeActive = r.withdrawnAt == 0 && (r.expiresAt == 0 || block.timestamp < r.expiresAt);
            // The triple's latest grant may supersede an older record, so an
            // older inactive record must never make `reported` true by itself;
            // conversely a record that should be active is only unreported if a
            // *newer* grant replaced the pointer — which fuzzGrant can't do
            // while it is active (ConsentAlreadyActive). So equivalence holds
            // for the latest record of each triple:
            if (this.getActiveConsentId(r.user, r.recipient, r.purpose) == _grantedIds[i]) {
                if (reported != shouldBeActive) return false;
            } else if (shouldBeActive) {
                // An active record must always be the triple's active pointer.
                return false;
            }
        }
        return true;
    }

    // Property: granting never creates a second simultaneously-active consent
    // for the same (user, recipient, purpose) triple.
    function echidna_single_active_consent_per_triple() public view returns (bool) {
        for (uint256 i = 0; i < _grantedIds.length; i++) {
            SharedStructs.ConsentRecord memory a = this.getConsent(_grantedIds[i]);
            if (a.withdrawnAt != 0 || (a.expiresAt != 0 && block.timestamp >= a.expiresAt)) continue;
            for (uint256 j = i + 1; j < _grantedIds.length; j++) {
                SharedStructs.ConsentRecord memory b = this.getConsent(_grantedIds[j]);
                if (b.withdrawnAt != 0 || (b.expiresAt != 0 && block.timestamp >= b.expiresAt)) continue;
                if (a.user == b.user && a.recipient == b.recipient && a.purpose == b.purpose) return false;
            }
        }
        return true;
    }

    // Property: consent records are append-only — count never decreases and
    // every granted id resolves to a record owned by this contract.
    function echidna_records_append_only() public view returns (bool) {
        if (this.getConsentCount() < _grantedIds.length) return false;
        for (uint256 i = 0; i < _grantedIds.length; i++) {
            if (this.getConsent(_grantedIds[i]).user != address(this)) return false;
        }
        return true;
    }

    // Property: zero scopes never pass the gate, whatever state fuzzing produced.
    function echidna_zero_scope_never_active() public returns (bool) {
        _seed++;
        address recipient = address(uint160(_seed));
        return !this.isConsentActive(address(this), recipient, bytes32(_seed), 0);
    }
}
