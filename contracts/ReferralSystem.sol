// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./IReferralSystem.sol";

/**
 * @title ReferralSystem
 * @notice Immutable, non-upgradeable referral tracking with off-chain reward calculation
 *         and on-chain settlement. The reward token is fixed at construction.
 * @dev AccessControl + Pausable + ReentrancyGuard + SafeERC20.
 * @custom:security-contact See security policy.
 */
contract ReferralSystem is IReferralSystem, AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Hard cap for batch operations.
    uint256 public constant MAX_BATCH_SIZE_LIMIT = 30;

    /// @notice Role authorised to allocate rewards (backend reward engine).
    bytes32 public constant REWARD_ROLE = keccak256("REWARD_ROLE");

    /// @notice Role authorised to register referrals on behalf of users (backend relayer).
    bytes32 public constant RELAYER_ROLE = keccak256("RELAYER_ROLE");

    /// @notice Role allowed to self-register a referrer (caller-attributed). Vetted addresses
    ///         only; a verified caller can only set its own referrer, never another user's.
    bytes32 public constant VERIFIED_ROLE = keccak256("VERIFIED_ROLE");

    /// @notice Role authorised to pause/unpause.
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @notice Default admin role (manages roles, batch registration, batch size).
    bytes32 public constant ADMIN_ROLE = DEFAULT_ADMIN_ROLE;

    /// @dev ERC20 token used for rewards (fixed at construction).
    IERC20 private immutable _rewardToken;

    /// @dev Immutable user→referrer registry.
    mapping(address => address) private _userToReferrer;

    /// @dev Pending unclaimed rewards per referrer.
    mapping(address => uint256) private _rewards;

    /// @dev Sum of all unclaimed reward balances (outstanding liability). Kept in sync so
    ///      allocations can be checked against the funded pool, guaranteeing every claim is
    ///      backed by tokens held by the contract.
    uint256 private _totalAllocated;

    /// @dev Number of users registered under each referrer.
    mapping(address => uint256) private _referralCounts;

    /// @dev Current maximum batch size (admin-adjustable, never above MAX_BATCH_SIZE_LIMIT).
    uint256 private _maxBatchSize;

    /// @notice Initialises roles and the (immutable) reward token.
    /// @param initialAdmin Receives DEFAULT_ADMIN_ROLE and PAUSER_ROLE.
    /// @param initialRewarder Receives REWARD_ROLE (backend reward engine key).
    /// @param initialRelayer Receives RELAYER_ROLE (backend registration key).
    /// @param rewardToken_ Address of the ERC20 reward token.
    constructor(address initialAdmin, address initialRewarder, address initialRelayer, address rewardToken_) {
        if (
            initialAdmin == address(0) ||
            initialRewarder == address(0) ||
            initialRelayer == address(0) ||
            rewardToken_ == address(0)
        ) {
            revert InvalidAddress();
        }
        _rewardToken = IERC20(rewardToken_);
        _grantRole(ADMIN_ROLE, initialAdmin);
        _grantRole(PAUSER_ROLE, initialAdmin);
        _grantRole(REWARD_ROLE, initialRewarder);
        _grantRole(RELAYER_ROLE, initialRelayer);
        _maxBatchSize = MAX_BATCH_SIZE_LIMIT;
        emit RewardTokenSet(rewardToken_);
    }

    // ----------------------------- Registration -----------------------------

    /// @inheritdoc IReferralSystem
    function registerReferral(address referrer) external onlyRole(VERIFIED_ROLE) whenNotPaused {
        _registerReferral(msg.sender, referrer);
    }

    /// @inheritdoc IReferralSystem
    function registerReferralFor(address user, address referrer)
        external
        onlyRole(RELAYER_ROLE)
        whenNotPaused
    {
        _registerReferral(user, referrer);
    }

    /// @inheritdoc IReferralSystem
    function batchRegisterReferral(address[] calldata users, address[] calldata referrers)
        external
        onlyRole(ADMIN_ROLE)
        whenNotPaused
    {
        uint256 length = users.length;
        if (length == 0) revert EmptyBatch();
        if (length > _maxBatchSize) revert BatchLimitExceeded();
        if (length != referrers.length) revert NoArrayParity();

        for (uint256 i = 0; i < length; i++) {
            _registerReferral(users[i], referrers[i]);
        }
    }

    // ------------------------------- Rewards --------------------------------

    /// @inheritdoc IReferralSystem
    function allocateReward(address referrer, uint256 amount) external onlyRole(REWARD_ROLE) whenNotPaused {
        if (amount == 0) revert InvalidInput();
        _allocateReward(referrer, amount);
    }

    /// @inheritdoc IReferralSystem
    function batchAllocateRewards(address[] calldata referrers, uint256[] calldata amounts)
        external
        onlyRole(REWARD_ROLE)
        whenNotPaused
    {
        uint256 length = referrers.length;
        if (length == 0) revert EmptyBatch();
        if (length > _maxBatchSize) revert BatchLimitExceeded();
        if (length != amounts.length) revert NoArrayParity();

        for (uint256 i = 0; i < length; i++) {
            if (amounts[i] == 0) revert InvalidInput(); // fail-fast: no silent skips
            _allocateReward(referrers[i], amounts[i]);
        }
    }

    /// @inheritdoc IReferralSystem
    /// @dev Intentionally not `whenNotPaused`: pausing halts accrual/registration but must never
    ///      trap rewards a referrer has already earned.
    function claimRewards() external nonReentrant {
        address referrer = msg.sender;
        uint256 amount = _rewards[referrer];
        if (amount == 0) revert NoRewardsToClaim();

        // CEI: effects before interaction.
        _rewards[referrer] = 0;
        _totalAllocated -= amount;
        _rewardToken.safeTransfer(referrer, amount);
        emit RewardsClaimed(referrer, amount);
    }

    /// @inheritdoc IReferralSystem
    function depositRewardPool(uint256 amount) external nonReentrant {
        if (amount == 0) revert InvalidInput();
        // Measure the actual delta so the event is correct for fee-on-transfer/rebasing
        // tokens (solvency already reads balanceOf at allocation time).
        uint256 balanceBefore = _rewardToken.balanceOf(address(this));
        _rewardToken.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = _rewardToken.balanceOf(address(this)) - balanceBefore;
        emit RewardPoolDeposited(msg.sender, received);
    }

    // ----------------------------- Administration ----------------------------

    /// @inheritdoc IReferralSystem
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @inheritdoc IReferralSystem
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @inheritdoc IReferralSystem
    function setMaxBatchSize(uint256 newSize) external onlyRole(ADMIN_ROLE) {
        if (newSize == 0 || newSize > MAX_BATCH_SIZE_LIMIT) revert InvalidInput();
        uint256 oldSize = _maxBatchSize;
        _maxBatchSize = newSize;
        emit MaxBatchSizeUpdated(oldSize, newSize);
    }

    // ------------------------------ View Functions ----------------------------

    /// @inheritdoc IReferralSystem
    function getReferrer(address user) external view returns (address) {
        return _userToReferrer[user];
    }

    /// @inheritdoc IReferralSystem
    function getRewardBalance(address referrer) external view returns (uint256) {
        return _rewards[referrer];
    }

    /// @inheritdoc IReferralSystem
    function getReferralCount(address referrer) external view returns (uint256) {
        return _referralCounts[referrer];
    }

    /// @inheritdoc IReferralSystem
    function isRegistered(address user) external view returns (bool) {
        return _userToReferrer[user] != address(0);
    }

    /// @inheritdoc IReferralSystem
    function getRewardToken() external view returns (address) {
        return address(_rewardToken);
    }

    /// @inheritdoc IReferralSystem
    function getRewardPoolBalance() external view returns (uint256) {
        return _rewardToken.balanceOf(address(this));
    }

    /// @inheritdoc IReferralSystem
    function getTotalAllocated() external view returns (uint256) {
        return _totalAllocated;
    }

    /// @inheritdoc IReferralSystem
    function getMaxBatchSize() external view returns (uint256) {
        return _maxBatchSize;
    }

    /// @dev Advertise support for the referral interface alongside AccessControl/ERC165.
    function supportsInterface(bytes4 interfaceId) public view override(AccessControl) returns (bool) {
        return interfaceId == type(IReferralSystem).interfaceId || super.supportsInterface(interfaceId);
    }

    // ------------------------------ Internal Helpers --------------------------

    function _registerReferral(address user, address referrer) internal {
        if (user == address(0) || referrer == address(0)) revert InvalidAddress();
        if (user == referrer) revert SelfReferral();
        if (_userToReferrer[user] != address(0)) revert AlreadyReferralSet();

        _userToReferrer[user] = referrer;
        unchecked {
            _referralCounts[referrer] += 1;
        }
        emit ReferralRegistered(user, referrer);
    }

    function _allocateReward(address referrer, uint256 amount) internal {
        if (referrer == address(0)) revert InvalidAddress();

        // Solvency: total outstanding liability must stay within the funded pool so every
        // accrued reward is claimable.
        uint256 newTotalAllocated = _totalAllocated + amount;
        if (newTotalAllocated > _rewardToken.balanceOf(address(this))) revert InsufficientRewardPool();
        _totalAllocated = newTotalAllocated;

        uint256 newTotal = _rewards[referrer] + amount;
        _rewards[referrer] = newTotal;
        emit RewardsAllocated(referrer, amount, newTotal);
    }
}
