// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./IConsentSystem.sol";
import "./structs.sol";

/**
 * @title ConsentSystem
 * @notice Immutable, non-upgradeable consent verification for the Medesy trust
 *         layer. Stores who consented to share what category of context with
 *         which provider, for what purpose, and until when — never the context
 *         itself. The backend gates every context hand-off on `isConsentActive`.
 * @dev AccessControl + Pausable, following the suite's conventions: caller-attributed
 *      entrypoints gated by VERIFIED_ROLE, relayer on-behalf `*For` variants gated by
 *      RELAYER_ROLE, shared errors from GenericErrors, events as the audit trail.
 *      Records are append-only: withdrawal stamps `withdrawnAt`, nothing is deleted
 *      or edited. Withdrawal is exempt from pause (mirroring `claimRewards`) — an
 *      emergency halt must never trap a user in a consent they want to revoke.
 *      No batch operations by design: consent is granted one user decision at a
 *      time; bulk backfills can loop the relayer path.
 * @custom:security-contact See security policy.
 */
contract ConsentSystem is IConsentSystem, AccessControl, Pausable {
    /// @notice Role allowed to manage roles (alias of DEFAULT_ADMIN_ROLE).
    bytes32 public constant ADMIN_ROLE = DEFAULT_ADMIN_ROLE;

    /// @notice Role allowed to grant/withdraw consent on behalf of users (backend).
    bytes32 public constant RELAYER_ROLE = keccak256("RELAYER_ROLE");

    /// @notice Role allowed to self-grant consent (caller-attributed). Vetted
    ///         addresses only; a verified caller can only grant its own consent.
    bytes32 public constant VERIFIED_ROLE = keccak256("VERIFIED_ROLE");

    /// @notice Role allowed to pause/unpause granting.
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @dev Total consent records ever created. Ids are 1-based; 0 means "none".
    uint256 private _consentCount;

    /// @dev consentId → record. Append-only; withdrawal stamps withdrawnAt.
    mapping(uint256 => SharedStructs.ConsentRecord) private _consents;

    /// @dev user → recipient → purpose → id of the most recent grant for that
    ///      triple. The record it points to may be withdrawn/expired; activity
    ///      is always re-checked against the record.
    mapping(address => mapping(address => mapping(bytes32 => uint256))) private _latestConsentId;

    /// @dev Number of consent records ever created per user.
    mapping(address => uint256) private _userConsentCount;

    /// @notice Initialises roles.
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
    }

    // ------------------------- Granting (caller-attributed) -------------------------

    /// @inheritdoc IConsentSystem
    function grantConsent(address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt)
        external
        onlyRole(VERIFIED_ROLE)
        whenNotPaused
        returns (uint256)
    {
        return _grantConsent(msg.sender, recipient, purpose, dataScopes, expiresAt);
    }

    // ------------------------- Granting (relayer on-behalf) -------------------------

    /// @inheritdoc IConsentSystem
    function grantConsentFor(address user, address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt)
        external
        onlyRole(RELAYER_ROLE)
        whenNotPaused
        returns (uint256)
    {
        if (user == address(0)) revert InvalidAddress();
        return _grantConsent(user, recipient, purpose, dataScopes, expiresAt);
    }

    // ---------------------------------- Withdrawal ----------------------------------
    // Deliberately not `whenNotPaused` and role-free for the owner: pausing halts new
    // grants but must never trap a user in a consent they want to revoke.

    /// @inheritdoc IConsentSystem
    function withdrawConsent(uint256 consentId) external {
        _withdrawConsent(msg.sender, consentId);
    }

    /// @inheritdoc IConsentSystem
    function withdrawConsentFor(address user, uint256 consentId) external onlyRole(RELAYER_ROLE) {
        if (user == address(0)) revert InvalidAddress();
        _withdrawConsent(user, consentId);
    }

    // ------------------------------- Administration -------------------------------

    /// @inheritdoc IConsentSystem
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @inheritdoc IConsentSystem
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // -------------------------------- View Functions --------------------------------

    /// @inheritdoc IConsentSystem
    function isConsentActive(address user, address recipient, bytes32 purpose, uint256 dataScopes)
        external
        view
        returns (bool)
    {
        if (dataScopes == 0) return false;
        uint256 id = _latestConsentId[user][recipient][purpose];
        if (id == 0) return false;
        SharedStructs.ConsentRecord storage record = _consents[id];
        if (!_isActive(record)) return false;
        return (record.dataScopes & dataScopes) == dataScopes;
    }

    /// @inheritdoc IConsentSystem
    function getConsent(uint256 consentId) external view returns (SharedStructs.ConsentRecord memory) {
        return _consents[consentId];
    }

    /// @inheritdoc IConsentSystem
    function getActiveConsentId(address user, address recipient, bytes32 purpose) external view returns (uint256) {
        uint256 id = _latestConsentId[user][recipient][purpose];
        if (id == 0 || !_isActive(_consents[id])) return 0;
        return id;
    }

    /// @inheritdoc IConsentSystem
    function getConsentCount() external view returns (uint256) {
        return _consentCount;
    }

    /// @inheritdoc IConsentSystem
    function getUserConsentCount(address user) external view returns (uint256) {
        return _userConsentCount[user];
    }

    /// @dev Advertise support for the consent interface alongside AccessControl/ERC165.
    function supportsInterface(bytes4 interfaceId) public view override(AccessControl) returns (bool) {
        return interfaceId == type(IConsentSystem).interfaceId || super.supportsInterface(interfaceId);
    }

    // ------------------------------- Internal Helpers -------------------------------

    /// @dev Active = not withdrawn and not past its (optional) expiry.
    function _isActive(SharedStructs.ConsentRecord storage record) private view returns (bool) {
        return record.withdrawnAt == 0 && (record.expiresAt == 0 || block.timestamp < record.expiresAt);
    }

    function _grantConsent(address user, address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt)
        internal
        returns (uint256 consentId)
    {
        if (recipient == address(0)) revert InvalidAddress();
        if (user == recipient) revert SelfConsent();
        if (purpose == bytes32(0) || dataScopes == 0) revert InvalidInput();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert InvalidInput();

        // One active consent per (user, recipient, purpose): re-granting over an
        // expired or withdrawn record is fine; over an active one requires an
        // explicit withdrawal first, keeping the audit trail unambiguous.
        uint256 latestId = _latestConsentId[user][recipient][purpose];
        if (latestId != 0 && _isActive(_consents[latestId])) revert ConsentAlreadyActive();

        unchecked {
            consentId = ++_consentCount;
            _userConsentCount[user] += 1;
        }
        _consents[consentId] = SharedStructs.ConsentRecord({
            user: user,
            grantedAt: uint64(block.timestamp),
            recipient: recipient,
            expiresAt: expiresAt,
            withdrawnAt: 0,
            purpose: purpose,
            dataScopes: dataScopes
        });
        _latestConsentId[user][recipient][purpose] = consentId;

        emit ConsentGranted(consentId, user, recipient, purpose, dataScopes, expiresAt);
    }

    function _withdrawConsent(address user, uint256 consentId) internal {
        SharedStructs.ConsentRecord storage record = _consents[consentId];
        if (record.user == address(0)) revert ConsentNotFound();
        if (record.user != user) revert NotConsentOwner();
        if (!_isActive(record)) revert ConsentNotActive();

        record.withdrawnAt = uint64(block.timestamp);
        emit ConsentWithdrawn(consentId, user, record.recipient, record.purpose);
    }
}
