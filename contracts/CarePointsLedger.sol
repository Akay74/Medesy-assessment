// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./ICarePointsLedger.sol";

/**
 * @title CarePointsLedger
 * @notice Immutable, non-upgradeable Care Points ledger: transparent, auditable,
 *         non-manipulable points for users and providers. Points are earned
 *         (adherence, follow-ups, screenings, onboarding, coordination) and
 *         redeemed for services — they are not tokens and cannot be withdrawn.
 * @dev AccessControl + Pausable, following the suite's conventions. Append-only:
 *      no clawback or admin balance adjustment exists — the only debit path is a
 *      user-authorized redemption. Because of that, redemption is `whenNotPaused`
 *      (deviating from `claimRewards`' pause exemption): with no clawback, pause
 *      is the fraud-containment tool and must freeze spending too. Reason codes
 *      are opaque bytes32; the canonical registry lives off-chain (src/lib/points.js).
 * @custom:security-contact See security policy.
 */
contract CarePointsLedger is ICarePointsLedger, AccessControl, Pausable {
    /// @notice Maximum batch size hard cap.
    uint256 public constant MAX_BATCH_SIZE_LIMIT = 30;

    /// @notice Role allowed to manage roles and batch size (alias of DEFAULT_ADMIN_ROLE).
    bytes32 public constant ADMIN_ROLE = DEFAULT_ADMIN_ROLE;

    /// @notice Role authorised to credit points (backend reward engine).
    bytes32 public constant REWARD_ROLE = keccak256("REWARD_ROLE");

    /// @notice Role allowed to redeem on behalf of accounts (backend relayer,
    ///         carrying a user-initiated redemption).
    bytes32 public constant RELAYER_ROLE = keccak256("RELAYER_ROLE");

    /// @notice Role allowed to self-redeem (caller-attributed). Vetted addresses
    ///         only; a verified caller can only spend its own points.
    bytes32 public constant VERIFIED_ROLE = keccak256("VERIFIED_ROLE");

    /// @notice Role authorised to pause/unpause.
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @dev Current spendable balance per account.
    mapping(address => uint256) private _balances;

    /// @dev Lifetime points earned per account. Invariant:
    ///      _balances[a] == _totalEarned[a] - _totalRedeemed[a].
    mapping(address => uint256) private _totalEarned;

    /// @dev Lifetime points redeemed per account.
    mapping(address => uint256) private _totalRedeemed;

    /// @dev Current maximum batch size (admin-adjustable, never above MAX_BATCH_SIZE_LIMIT).
    uint256 private _maxBatchSize;

    /// @notice Initialises roles and the default batch size.
    /// @param initialAdmin Receives DEFAULT_ADMIN_ROLE and PAUSER_ROLE.
    /// @param initialRewarder Receives REWARD_ROLE (backend reward engine key).
    /// @param initialRelayer Receives RELAYER_ROLE (backend redemption key).
    constructor(address initialAdmin, address initialRewarder, address initialRelayer) {
        if (initialAdmin == address(0) || initialRewarder == address(0) || initialRelayer == address(0)) {
            revert InvalidAddress();
        }
        _grantRole(ADMIN_ROLE, initialAdmin);
        _grantRole(PAUSER_ROLE, initialAdmin);
        _grantRole(REWARD_ROLE, initialRewarder);
        _grantRole(RELAYER_ROLE, initialRelayer);
        _maxBatchSize = MAX_BATCH_SIZE_LIMIT;
    }

    // -------------------------------- Earning --------------------------------

    /// @inheritdoc ICarePointsLedger
    function earnPoints(address account, uint256 amount, bytes32 reason) external onlyRole(REWARD_ROLE) whenNotPaused {
        _earnPoints(account, amount, reason);
    }

    /// @inheritdoc ICarePointsLedger
    function batchEarnPoints(address[] calldata accounts, uint256[] calldata amounts, bytes32[] calldata reasons)
        external
        onlyRole(REWARD_ROLE)
        whenNotPaused
    {
        uint256 length = accounts.length;
        if (length == 0) revert EmptyBatch();
        if (length > _maxBatchSize) revert BatchLimitExceeded();
        if (length != amounts.length || length != reasons.length) revert NoArrayParity();

        for (uint256 i = 0; i < length; i++) {
            _earnPoints(accounts[i], amounts[i], reasons[i]);
        }
    }

    // ------------------------------- Redemption -------------------------------
    // Deliberately `whenNotPaused` (unlike ReferralSystem.claimRewards): with no
    // clawback, pausing is the only containment for a compromised REWARD_ROLE key,
    // so it must freeze spending of fraudulently minted points too.

    /// @inheritdoc ICarePointsLedger
    function redeemPoints(uint256 amount, bytes32 reason) external onlyRole(VERIFIED_ROLE) whenNotPaused {
        _redeemPoints(msg.sender, amount, reason);
    }

    /// @inheritdoc ICarePointsLedger
    function redeemPointsFor(address account, uint256 amount, bytes32 reason)
        external
        onlyRole(RELAYER_ROLE)
        whenNotPaused
    {
        if (account == address(0)) revert InvalidAddress();
        _redeemPoints(account, amount, reason);
    }

    // ----------------------------- Administration ----------------------------

    /// @inheritdoc ICarePointsLedger
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @inheritdoc ICarePointsLedger
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @inheritdoc ICarePointsLedger
    function setMaxBatchSize(uint256 newSize) external onlyRole(ADMIN_ROLE) {
        if (newSize == 0 || newSize > MAX_BATCH_SIZE_LIMIT) revert InvalidInput();
        uint256 oldSize = _maxBatchSize;
        _maxBatchSize = newSize;
        emit MaxBatchSizeUpdated(oldSize, newSize);
    }

    // ------------------------------ View Functions ----------------------------

    /// @inheritdoc ICarePointsLedger
    function getPointsBalance(address account) external view returns (uint256) {
        return _balances[account];
    }

    /// @inheritdoc ICarePointsLedger
    function getTotalEarned(address account) external view returns (uint256) {
        return _totalEarned[account];
    }

    /// @inheritdoc ICarePointsLedger
    function getTotalRedeemed(address account) external view returns (uint256) {
        return _totalRedeemed[account];
    }

    /// @inheritdoc ICarePointsLedger
    function getMaxBatchSize() external view returns (uint256) {
        return _maxBatchSize;
    }

    /// @dev Advertise support for the ledger interface alongside AccessControl/ERC165.
    function supportsInterface(bytes4 interfaceId) public view override(AccessControl) returns (bool) {
        return interfaceId == type(ICarePointsLedger).interfaceId || super.supportsInterface(interfaceId);
    }

    // ------------------------------ Internal Helpers --------------------------

    function _earnPoints(address account, uint256 amount, bytes32 reason) internal {
        if (account == address(0)) revert InvalidAddress();
        if (amount == 0 || reason == bytes32(0)) revert InvalidInput();

        uint256 newBalance = _balances[account] + amount;
        _balances[account] = newBalance;
        unchecked {
            // Cannot overflow: bounded by the checked balance addition above.
            _totalEarned[account] += amount;
        }
        emit PointsEarned(account, amount, reason, newBalance);
    }

    function _redeemPoints(address account, uint256 amount, bytes32 reason) internal {
        if (amount == 0 || reason == bytes32(0)) revert InvalidInput();
        uint256 balance = _balances[account];
        if (amount > balance) revert InsufficientPoints();

        uint256 newBalance;
        unchecked {
            // Safe: amount <= balance checked above; redeemed never exceeds earned.
            newBalance = balance - amount;
            _totalRedeemed[account] += amount;
        }
        _balances[account] = newBalance;
        emit PointsRedeemed(account, amount, reason, newBalance);
    }
}
