// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../contracts/MedesyActivityTracker.sol";
import "../contracts/structs.sol";

contract TestMedesyActivityTracker is MedesyActivityTracker {
    constructor() MedesyActivityTracker(address(this)) {}

    // Property: After anchoring an identity, it should be retrievable
    function echidna_identity_retrievable() public returns (bool) {
        bytes32 testHash = keccak256(abi.encodePacked(block.timestamp, msg.sender));
        this.anchorIdentity(testHash);
        
        SharedStructs.IdentityAnchor memory anchor = this.getIdentityAnchor(address(this));
        
        return anchor.isSet && anchor.identityHash == testHash;
    }
}