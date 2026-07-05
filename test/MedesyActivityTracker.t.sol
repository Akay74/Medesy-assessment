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

    // Property: a freshly anchored, unique audit hash is recorded in the audit
    // registry only — never in the activity registry, and never inflating the
    // actor's activity count.
    function echidna_audit_registry_separate() public returns (bool) {
        _seed++;
        bytes32 h = keccak256(abi.encodePacked("audit", _seed, address(this)));
        if (this.isAuditAnchored(h) || this.isActivityAnchored(h)) return true; // skip improbable collisions
        uint256 auditBefore = this.getAuditCount(address(this));
        uint256 activityBefore = this.getActivityCount(address(this));
        this.anchorAuditFor(address(this), h);
        return
            this.isAuditAnchored(h) &&
            !this.isActivityAnchored(h) &&
            this.getAuditCount(address(this)) == auditBefore + 1 &&
            this.getActivityCount(address(this)) == activityBefore;
    }

    // Property: a duplicate audit anchor always reverts, leaving the count unchanged.
    function echidna_audit_duplicate_rejected() public returns (bool) {
        _seed++;
        bytes32 h = keccak256(abi.encodePacked("dup-audit", _seed, address(this)));
        if (this.isAuditAnchored(h)) return true;
        this.anchorAuditFor(address(this), h);
        uint256 count = this.getAuditCount(address(this));
        try this.anchorAuditFor(address(this), h) {
            return false; // duplicate must never succeed
        } catch {
            return this.isAuditAnchored(h) && this.getAuditCount(address(this)) == count;
        }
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
