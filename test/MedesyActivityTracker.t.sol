// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../contracts/MedesyActivityTracker.sol";
import "../contracts/structs.sol";

contract TestMedesyActivityTracker is MedesyActivityTracker {
    uint256 private _seed;

    // Grant all roles to this test contract so it can exercise every path.
    constructor() MedesyActivityTracker(address(this), address(this), address(this)) {
        _grantRole(VERIFIED_ROLE, address(this));
    }

    // Property: a freshly anchored, unique activity hash is always reported as
    // anchored, and the per-user count increments by exactly one.
    function echidna_activity_anchored_is_recorded() public returns (bool) {
        _seed++;
        bytes32 h = keccak256(abi.encodePacked(_seed, address(this)));
        if (this.isActivityAnchored(h)) return true; // skip improbable collisions
        uint256 before = this.getActivityCount(address(this));
        this.anchorActivity(h);
        return this.isActivityAnchored(h) && this.getActivityCount(address(this)) == before + 1;
    }

    // Property: identity, once anchored, stays set and immutable.
    function echidna_identity_immutable() public returns (bool) {
        SharedStructs.IdentityAnchor memory anchor = this.getIdentityAnchor(address(this));
        if (!anchor.isSet) {
            this.anchorIdentity(keccak256(abi.encodePacked("identity", address(this))));
            return true;
        }
        // Already set: a second anchor must revert, leaving the record unchanged.
        try this.anchorIdentity(keccak256(abi.encodePacked("other"))) {
            return false; // should not succeed
        } catch {
            SharedStructs.IdentityAnchor memory after_ = this.getIdentityAnchor(address(this));
            return after_.identityHash == anchor.identityHash && after_.isSet;
        }
    }
}
