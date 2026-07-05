// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SharedStructs
 * @notice Common data structures used across multiple contracts.
 * @dev Activity history is no longer stored on-chain (it is reconstructed from
 *      `ActivityAnchored` events); only the one-time identity anchor and consent
 *      records are persisted.
 */
library SharedStructs {
    /// @notice Identity anchoring record.
    struct IdentityAnchor {
        bytes32 identityHash; ///< Hash of identity document or commitment.
        uint256 timestamp;    ///< Block timestamp when identity was anchored.
        bool isSet;           ///< Whether identity is already set.
    }

    /// @notice A single consent grant. Field order packs user+grantedAt and
    ///         recipient+expiresAt into shared storage slots.
    struct ConsentRecord {
        address user;        ///< Who granted the consent (owns the record).
        uint64 grantedAt;    ///< Block timestamp of the grant.
        address recipient;   ///< Provider wallet the consent is granted to.
        uint64 expiresAt;    ///< Expiry timestamp; 0 = active until withdrawn.
        uint64 withdrawnAt;  ///< Withdrawal timestamp; 0 = not withdrawn.
        bytes32 purpose;     ///< Opaque purpose code (defined off-chain, e.g. keccak of "CONSULTATION").
        uint256 dataScopes;  ///< Bitmask of data-scope flags (defined off-chain). Never PII.
    }
}
