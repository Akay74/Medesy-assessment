// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./errors.sol";

/**
 * @title IReferralSystem
 * @notice Interface for a referral tracking system with off-chain reward calculation
 *         and on-chain settlement.
 * @dev Referrer attribution is immutable once set. Rewards accrue per referrer and are
 *      self-claimed. The reward token is fixed at construction (immutable).
 */
interface IReferralSystem is GenericErrors {
    // Events

    /// @notice Emitted when a user is registered with a referrer (immutable link).
    event ReferralRegistered(address indexed user, address indexed referrer);

    /// @notice Emitted when rewards are allocated to a referrer.
    /// @param newTotal Running balance after this allocation (saves indexers an SLOAD).
    event RewardsAllocated(address indexed referrer, uint256 amount, uint256 newTotal);

    /// @notice Emitted when a referrer claims rewards.
    event RewardsClaimed(address indexed referrer, uint256 amount);

    /// @notice Emitted once at construction with the fixed reward token.
    event RewardTokenSet(address indexed token);

    /// @notice Emitted when the reward pool is funded.
    /// @param amount Tokens actually received by the pool (net of any transfer fee).
    event RewardPoolDeposited(address indexed depositor, uint256 amount);

    /// @notice Emitted when the maximum batch size is changed by admin.
    event MaxBatchSizeUpdated(uint256 oldSize, uint256 newSize);

    // Core Functions

    /// @notice Registers the caller (msg.sender) under `referrer`. Callable by VERIFIED_ROLE;
    ///         self-attributed so a caller can never set another user's referrer. Immutable once set.
    /// @dev Attribution is permanent by design: no on-chain reassignment, reset, or admin
    ///      override. Corrections are handled off-chain.
    function registerReferral(address referrer) external;

    /// @notice Registers a single user→referrer link on behalf of `user`. Callable by RELAYER_ROLE.
    /// @dev Relayer-attributed counterpart to `registerReferral`, mirroring the activity
    ///      tracker's on-behalf pattern so the backend relayer is the only writer on-chain.
    ///      Immutable once set.
    function registerReferralFor(address user, address referrer) external;

    /// @notice Batch registers user→referrer pairs. Callable by DEFAULT_ADMIN_ROLE.
    function batchRegisterReferral(address[] calldata users, address[] calldata referrers) external;

    /// @notice Credits a single referrer's reward balance. Callable by REWARD_ROLE.
    function allocateReward(address referrer, uint256 amount) external;

    /// @notice Credits multiple referrers' balances. Callable by REWARD_ROLE. Fail-fast: reverts on
    ///         any zero amount (no silent skips), like all batch operations.
    function batchAllocateRewards(address[] calldata referrers, uint256[] calldata amounts) external;

    /// @notice Withdraws the caller's entire reward balance. Available even while paused, so
    ///         already-earned rewards are never trapped.
    function claimRewards() external;

    /// @notice Pulls `amount` reward tokens from the caller into the reward pool. The pool is
    ///         credited with (and the event reports) the amount actually received.
    function depositRewardPool(uint256 amount) external;

    // Administration

    /// @notice Halts registration and allocation (claiming stays open). Callable by PAUSER_ROLE.
    function pause() external;

    /// @notice Resumes operations. Callable by PAUSER_ROLE.
    function unpause() external;

    /// @notice Updates the maximum allowed batch size. Callable by DEFAULT_ADMIN_ROLE.
    function setMaxBatchSize(uint256 newSize) external;

    // View Functions

    /// @notice Referrer of `user`, or zero address if unregistered.
    function getReferrer(address user) external view returns (address);

    /// @notice Pending unclaimed reward balance of `referrer`.
    function getRewardBalance(address referrer) external view returns (uint256);

    /// @notice Number of users registered under `referrer`.
    function getReferralCount(address referrer) external view returns (uint256);

    /// @notice Whether `user` has a referrer set.
    function isRegistered(address user) external view returns (bool);

    /// @notice Address of the (immutable) ERC20 reward token.
    function getRewardToken() external view returns (address);

    /// @notice Total reward tokens held by the contract.
    function getRewardPoolBalance() external view returns (uint256);

    /// @notice Total outstanding (allocated but unclaimed) reward liability.
    /// @dev Allocations are capped so this never exceeds `getRewardPoolBalance()`.
    function getTotalAllocated() external view returns (uint256);

    /// @notice Current maximum batch size.
    function getMaxBatchSize() external view returns (uint256);
}
