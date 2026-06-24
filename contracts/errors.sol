// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title GenericErrors
 * @notice Central custom errors used across all protocol contracts.
 * @dev Inherited by interface contracts to standardise error handling. Only
 *      errors actually used by the suite are declared here.
 */
interface GenericErrors {
    /// @notice Thrown when a zero or forbidden address is provided.
    error InvalidAddress();

    /// @notice Thrown when a scalar input is zero or otherwise out of range.
    error InvalidInput();

    /// @notice Thrown when a batch array contains zero elements.
    error EmptyBatch();

    /// @notice Thrown when batch input arrays have mismatched lengths.
    error NoArrayParity();

    /// @notice Thrown when a batch operation exceeds the hard cap of 30 items.
    error BatchLimitExceeded();

    // ----------------------- Activity Tracker errors -----------------------

    /// @notice Thrown when an activity hash is zero.
    error InvalidActivityHash();

    /// @notice Thrown when an activity hash has already been anchored (global uniqueness).
    error DuplicateActivityAnchor();

    /// @notice Thrown when an identity hash is already set for an address.
    error IdentityAlreadySet();

    // ----------------------- Referral System errors ------------------------

    /// @notice Thrown when a user tries to refer themselves.
    error SelfReferral();

    /// @notice Thrown when a referral mapping is already set for a user.
    error AlreadyReferralSet();

    /// @notice Thrown when a referrer has no rewards to claim.
    error NoRewardsToClaim();

    /// @notice Thrown when an allocation would exceed the funded reward pool balance.
    error InsufficientRewardPool();
}
