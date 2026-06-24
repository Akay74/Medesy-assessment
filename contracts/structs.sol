// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SharedStructs
 * @notice Common data structures used across multiple contracts.
 * @dev Activity history is no longer stored on-chain (it is reconstructed from
 *      `ActivityAnchored` events); only the one-time identity anchor is persisted.
 */
library SharedStructs {
    /// @notice Identity anchoring record.
    struct IdentityAnchor {
        bytes32 identityHash; ///< Hash of identity document or commitment.
        uint256 timestamp;    ///< Block timestamp when identity was anchored.
        bool isSet;           ///< Whether identity is already set.
    }
}
