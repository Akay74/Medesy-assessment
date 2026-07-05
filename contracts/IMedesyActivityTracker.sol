// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./errors.sol";
import "./structs.sol";

/**
 * @title IMedesyActivityTracker
 * @notice Interface for healthcare activity tracking and identity anchoring.
 * @dev Activities are anchored as globally-unique hashes; history is read from
 *      events, not on-chain storage. Each anchoring action exists in a
 *      caller-attributed form (`msg.sender`) and a relayer-attributed
 *      on-behalf form (`*For`, gated by RELAYER_ROLE).
 */
interface IMedesyActivityTracker is GenericErrors {
    // Events

    /// @notice Emitted when an activity is anchored (single or per batch item).
    /// @param user Address the activity is attributed to.
    /// @param activityHash Hash of the off-chain activity data.
    /// @param timestamp Block timestamp of the anchoring.
    event ActivityAnchored(address indexed user, bytes32 indexed activityHash, uint256 timestamp);

    /// @notice Emitted when an address anchors an identity commitment.
    /// @param user Address the identity is attributed to.
    /// @param identityHash Hash of identity document or commitment.
    /// @param timestamp Block timestamp.
    event IdentityAnchored(address indexed user, bytes32 indexed identityHash, uint256 timestamp);

    /// @notice Emitted when an internal audit event is anchored (single or per batch item).
    /// @dev Distinct from `ActivityAnchored` so indexers can separate user activity
    ///      from Medesy's internal operational audit trail (care-plan edits, referral
    ///      edits, consent-withdrawal reasons, …) without parsing hash preimages.
    /// @param actor Address the operational action is attributed to (staff/provider/system identity).
    /// @param auditHash Hash of the off-chain audit record (see src/lib/hash.js `hashAuditEvent`).
    /// @param timestamp Block timestamp of the anchoring.
    event AuditAnchored(address indexed actor, bytes32 indexed auditHash, uint256 timestamp);

    /// @notice Emitted when the maximum batch size is updated by admin.
    event MaxBatchSizeUpdated(uint256 oldSize, uint256 newSize);

    // Core Functions (caller-attributed, VERIFIED_ROLE)

    /// @notice Anchors a single activity hash for the caller. Callable by VERIFIED_ROLE.
    function anchorActivity(bytes32 activityHash) external;

    /// @notice Anchors multiple activity hashes for the caller in one transaction. Callable by VERIFIED_ROLE.
    function anchorActivityBatch(bytes32[] calldata activityHashes) external;

    /// @notice Anchors a one-time identity hash for the caller. Callable by VERIFIED_ROLE.
    /// @dev Permanent and immutable: there is no on-chain correction, reset, or admin override
    ///      (an editable record would defeat the tamper-resistance guarantee). A mistaken anchor
    ///      is remediated off-chain — the off-chain layer is the source of truth and can, e.g.,
    ///      re-issue the user a fresh address.
    function anchorIdentity(bytes32 identityHash) external;

    // Core Functions (relayer-attributed, RELAYER_ROLE)

    /// @notice Anchors a single activity hash on behalf of `user`.
    function anchorActivityFor(address user, bytes32 activityHash) external;

    /// @notice Anchors multiple activity hashes on behalf of `user`.
    function anchorActivityBatchFor(address user, bytes32[] calldata activityHashes) external;

    /// @notice Anchors a one-time identity hash on behalf of `user`.
    function anchorIdentityFor(address user, bytes32 identityHash) external;

    // Audit Anchoring (relayer-attributed, RELAYER_ROLE)
    // Internal operational actions (care-plan edits, referral edits, consent-withdrawal
    // reasons) anchored as tamper-evident proofs. Deliberately relayer-only — the audit
    // trail is a platform function, not a self-service one — and kept in a separate
    // registry/count so audit events never pollute user activity history.

    /// @notice Anchors a single audit hash attributed to `actor`.
    function anchorAuditFor(address actor, bytes32 auditHash) external;

    /// @notice Anchors multiple audit hashes attributed to `actor` in one transaction.
    function anchorAuditBatchFor(address actor, bytes32[] calldata auditHashes) external;

    // Administration

    /// @notice Halts all anchoring. Callable by PAUSER_ROLE.
    function pause() external;

    /// @notice Resumes anchoring. Callable by PAUSER_ROLE.
    function unpause() external;

    /// @notice Updates the maximum allowed batch size. Callable by DEFAULT_ADMIN_ROLE.
    function setMaxBatchSize(uint256 newSize) external;

    // View Functions

    /// @notice Total number of activities attributed to `user`.
    function getActivityCount(address user) external view returns (uint256);

    /// @notice Whether `activityHash` has ever been anchored (global uniqueness registry).
    function isActivityAnchored(bytes32 activityHash) external view returns (bool);

    /// @notice Total number of audit events attributed to `actor`.
    function getAuditCount(address actor) external view returns (uint256);

    /// @notice Whether `auditHash` has ever been anchored (separate registry from activities).
    function isAuditAnchored(bytes32 auditHash) external view returns (bool);

    /// @notice Identity anchor record for `user` (identityHash, timestamp, isSet).
    function getIdentityAnchor(address user) external view returns (SharedStructs.IdentityAnchor memory);

    /// @notice Current maximum batch size (default 30).
    function getMaxBatchSize() external view returns (uint256);
}
