// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./IMedesyActivityTracker.sol";
import "./structs.sol";

/**
 * @title MedesyActivityTracker
 * @notice Immutable, non-upgradeable contract for healthcare activity tracking, identity
 *         anchoring, and the internal operational audit trail.
 * @dev Anchors globally-unique activity hashes (duplicate hashes revert), a one-time identity
 *      hash per address, and relayer-only audit hashes in a separate registry. History is read
 *      from `ActivityAnchored`/`AuditAnchored` events rather than stored on-chain, keeping
 *      per-anchor gas low. Activity anchoring exists in a caller-attributed form and a
 *      RELAYER_ROLE-gated on-behalf form so a backend relayer can attribute proofs to the real actor.
 * @custom:security-contact See security policy.
 */
contract MedesyActivityTracker is IMedesyActivityTracker, AccessControl, Pausable {
    /// @notice Maximum batch size hard cap.
    uint256 public constant MAX_BATCH_SIZE_LIMIT = 30;

    /// @notice Role allowed to update system parameters (e.g., max batch size).
    bytes32 public constant ADMIN_ROLE = DEFAULT_ADMIN_ROLE;

    /// @notice Role allowed to anchor activities/identities on behalf of users (backend).
    bytes32 public constant RELAYER_ROLE = keccak256("RELAYER_ROLE");

    /// @notice Role allowed to self-anchor (caller-attributed). Vetted addresses only —
    ///         restricts the public anchoring paths to an allowlist so anonymous callers
    ///         cannot front-run/grief the globally-unique activity hashes.
    bytes32 public constant VERIFIED_ROLE = keccak256("VERIFIED_ROLE");

    /// @notice Role allowed to pause/unpause anchoring.
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @dev Number of activities attributed to each address.
    mapping(address => uint256) private _activityCount;

    /// @dev Global registry of anchored hashes — enforces cross-user uniqueness.
    mapping(bytes32 => bool) private _activityAnchors;

    /// @dev Number of audit events attributed to each actor. Separate from
    ///      _activityCount so internal audit anchors never inflate a user's
    ///      activity history.
    mapping(address => uint256) private _auditCount;

    /// @dev Global registry of anchored audit hashes (separate from activities).
    mapping(bytes32 => bool) private _auditAnchors;

    /// @dev One-time identity anchor per address.
    mapping(address => SharedStructs.IdentityAnchor) private _identityAnchors;

    /// @dev Current maximum batch size (admin-adjustable, never above MAX_BATCH_SIZE_LIMIT).
    uint256 private _maxBatchSize;

    /// @notice Initialises roles and the default batch size.
    /// @param initialAdmin Receives DEFAULT_ADMIN_ROLE.
    /// @param initialRelayer Receives RELAYER_ROLE (backend submission key).
    /// @param initialPauser Receives PAUSER_ROLE (emergency halt key).
    constructor(address initialAdmin, address initialRelayer, address initialPauser) {
        if (initialAdmin == address(0) || initialRelayer == address(0) || initialPauser == address(0)) {
            revert InvalidAddress();
        }
        _grantRole(ADMIN_ROLE, initialAdmin);
        _grantRole(RELAYER_ROLE, initialRelayer);
        _grantRole(PAUSER_ROLE, initialPauser);
        _maxBatchSize = MAX_BATCH_SIZE_LIMIT;
    }

    // ------------------------- Anchoring (caller-attributed) -------------------------

    /// @inheritdoc IMedesyActivityTracker
    function anchorActivity(bytes32 activityHash) external onlyRole(VERIFIED_ROLE) whenNotPaused {
        _anchorActivity(msg.sender, activityHash);
    }

    /// @inheritdoc IMedesyActivityTracker
    function anchorActivityBatch(bytes32[] calldata activityHashes) external onlyRole(VERIFIED_ROLE) whenNotPaused {
        _anchorActivityBatch(msg.sender, activityHashes);
    }

    /// @inheritdoc IMedesyActivityTracker
    function anchorIdentity(bytes32 identityHash) external onlyRole(VERIFIED_ROLE) whenNotPaused {
        _anchorIdentity(msg.sender, identityHash);
    }

    // ------------------------- Anchoring (relayer on-behalf) -------------------------

    /// @inheritdoc IMedesyActivityTracker
    function anchorActivityFor(address user, bytes32 activityHash) external onlyRole(RELAYER_ROLE) whenNotPaused {
        if (user == address(0)) revert InvalidAddress();
        _anchorActivity(user, activityHash);
    }

    /// @inheritdoc IMedesyActivityTracker
    function anchorActivityBatchFor(address user, bytes32[] calldata activityHashes) external onlyRole(RELAYER_ROLE) whenNotPaused {
        if (user == address(0)) revert InvalidAddress();
        _anchorActivityBatch(user, activityHashes);
    }

    /// @inheritdoc IMedesyActivityTracker
    function anchorIdentityFor(address user, bytes32 identityHash) external onlyRole(RELAYER_ROLE) whenNotPaused {
        if (user == address(0)) revert InvalidAddress();
        _anchorIdentity(user, identityHash);
    }

    // ------------------------- Audit anchoring (relayer-only) -------------------------
    // The internal audit trail (care-plan edits, referral edits, consent-withdrawal
    // reasons) is a platform function — no VERIFIED_ROLE self-service path by design.

    /// @inheritdoc IMedesyActivityTracker
    function anchorAuditFor(address actor, bytes32 auditHash) external onlyRole(RELAYER_ROLE) whenNotPaused {
        if (actor == address(0)) revert InvalidAddress();
        _anchorAudit(actor, auditHash);
    }

    /// @inheritdoc IMedesyActivityTracker
    function anchorAuditBatchFor(address actor, bytes32[] calldata auditHashes) external onlyRole(RELAYER_ROLE) whenNotPaused {
        if (actor == address(0)) revert InvalidAddress();
        uint256 length = auditHashes.length;
        if (length == 0) revert EmptyBatch();
        if (length > _maxBatchSize) revert BatchLimitExceeded();
        for (uint256 i = 0; i < length; i++) {
            _anchorAudit(actor, auditHashes[i]);
        }
    }

    // ------------------------------- Administration -------------------------------

    /// @inheritdoc IMedesyActivityTracker
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @inheritdoc IMedesyActivityTracker
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @inheritdoc IMedesyActivityTracker
    function setMaxBatchSize(uint256 newSize) external onlyRole(ADMIN_ROLE) {
        if (newSize == 0 || newSize > MAX_BATCH_SIZE_LIMIT) revert InvalidInput();
        uint256 oldSize = _maxBatchSize;
        _maxBatchSize = newSize;
        emit MaxBatchSizeUpdated(oldSize, newSize);
    }

    // -------------------------------- View Functions --------------------------------

    /// @inheritdoc IMedesyActivityTracker
    function getActivityCount(address user) external view returns (uint256) {
        return _activityCount[user];
    }

    /// @inheritdoc IMedesyActivityTracker
    function isActivityAnchored(bytes32 activityHash) external view returns (bool) {
        return _activityAnchors[activityHash];
    }

    /// @inheritdoc IMedesyActivityTracker
    function getAuditCount(address actor) external view returns (uint256) {
        return _auditCount[actor];
    }

    /// @inheritdoc IMedesyActivityTracker
    function isAuditAnchored(bytes32 auditHash) external view returns (bool) {
        return _auditAnchors[auditHash];
    }

    /// @inheritdoc IMedesyActivityTracker
    function getIdentityAnchor(address user) external view returns (SharedStructs.IdentityAnchor memory) {
        return _identityAnchors[user];
    }

    /// @inheritdoc IMedesyActivityTracker
    function getMaxBatchSize() external view returns (uint256) {
        return _maxBatchSize;
    }

    /// @dev Advertise support for the tracker interface alongside AccessControl/ERC165.
    function supportsInterface(bytes4 interfaceId) public view override(AccessControl) returns (bool) {
        return interfaceId == type(IMedesyActivityTracker).interfaceId || super.supportsInterface(interfaceId);
    }

    // ------------------------------- Internal Helpers -------------------------------

    function _anchorActivity(address user, bytes32 activityHash) internal {
        if (activityHash == bytes32(0)) revert InvalidActivityHash();
        if (_activityAnchors[activityHash]) revert DuplicateActivityAnchor();
        _activityAnchors[activityHash] = true;
        unchecked {
            _activityCount[user] += 1;
        }
        emit ActivityAnchored(user, activityHash, block.timestamp);
    }

    function _anchorActivityBatch(address user, bytes32[] calldata activityHashes) internal {
        uint256 length = activityHashes.length;
        if (length == 0) revert EmptyBatch();
        if (length > _maxBatchSize) revert BatchLimitExceeded();
        for (uint256 i = 0; i < length; i++) {
            _anchorActivity(user, activityHashes[i]);
        }
    }

    function _anchorAudit(address actor, bytes32 auditHash) internal {
        if (auditHash == bytes32(0)) revert InvalidAuditHash();
        if (_auditAnchors[auditHash]) revert DuplicateAuditAnchor();
        _auditAnchors[auditHash] = true;
        unchecked {
            _auditCount[actor] += 1;
        }
        emit AuditAnchored(actor, auditHash, block.timestamp);
    }

    function _anchorIdentity(address user, bytes32 identityHash) internal {
        if (identityHash == bytes32(0)) revert InvalidInput();
        SharedStructs.IdentityAnchor storage anchor = _identityAnchors[user];
        if (anchor.isSet) revert IdentityAlreadySet();
        anchor.identityHash = identityHash;
        anchor.timestamp = block.timestamp;
        anchor.isSet = true;
        emit IdentityAnchored(user, identityHash, block.timestamp);
    }
}
