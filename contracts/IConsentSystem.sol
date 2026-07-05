// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./errors.sol";
import "./structs.sol";

/**
 * @title IConsentSystem
 * @notice Interface for on-chain consent verification — the gate the backend's
 *         Context Engine checks before releasing any patient context to a
 *         participant (doctor, pharmacy, laboratory, …).
 * @dev Design decisions (settled before implementation, recorded here):
 *      - **Re-grantable:** unlike identity anchors and referral attribution
 *        (permanent by design), consent is cyclical — a user may withdraw and
 *        later grant again. Each grant is a new immutable record; the full
 *        grant/withdraw trail lives in events. At most one consent per
 *        (user, recipient, purpose) is active at a time; granting over an
 *        active one reverts (withdraw first — an explicit trail beats an
 *        implicit replace).
 *      - **Recipient = wallet address:** a specific provider's address, giving
 *        a precise audit trail, consistent with the rest of the suite.
 *      - **Optional expiry:** each grant may carry `expiresAt` (0 = active
 *        until withdrawn). An expired consent is inactive without any
 *        transaction; the contract is immutable, so this field cannot be
 *        added later.
 *      - `purpose` (bytes32 code) and `dataScopes` (bitmask) are opaque to the
 *        contract; their canonical registry is defined off-chain. No PII, no
 *        health data — codes and flags only.
 *      - Records are never deleted or edited; withdrawal stamps `withdrawnAt`.
 *        History is reconstructed from events, like the activity tracker.
 */
interface IConsentSystem is GenericErrors {
    // Events

    /// @notice Emitted when a consent is granted.
    /// @param consentId Sequential id of the new consent record (1-based).
    /// @param user Who granted the consent.
    /// @param recipient Provider wallet the consent is granted to.
    /// @param purpose Opaque purpose code.
    /// @param dataScopes Bitmask of granted data scopes.
    /// @param expiresAt Expiry timestamp (0 = until withdrawn).
    event ConsentGranted(
        uint256 indexed consentId,
        address indexed user,
        address indexed recipient,
        bytes32 purpose,
        uint256 dataScopes,
        uint64 expiresAt
    );

    /// @notice Emitted when a consent is withdrawn by its owner (or the relayer on their behalf).
    event ConsentWithdrawn(
        uint256 indexed consentId,
        address indexed user,
        address indexed recipient,
        bytes32 purpose
    );

    // Core Functions (caller-attributed, VERIFIED_ROLE)

    /// @notice Grants consent from the caller (msg.sender) to `recipient`. Callable by
    ///         VERIFIED_ROLE; self-attributed so a caller can never grant another user's consent.
    /// @return consentId Id of the new consent record.
    function grantConsent(address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt)
        external
        returns (uint256 consentId);

    /// @notice Withdraws a consent owned by the caller. Deliberately callable by anyone who
    ///         owns the record (no role) and available **even while paused** — a user must
    ///         never be trapped in a consent they want to revoke.
    function withdrawConsent(uint256 consentId) external;

    // Core Functions (relayer-attributed, RELAYER_ROLE)

    /// @notice Grants consent on behalf of `user` (backend relayer pays gas; the record is
    ///         attributed to `user`).
    function grantConsentFor(address user, address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt)
        external
        returns (uint256 consentId);

    /// @notice Withdraws `user`'s consent on their behalf. Reverts unless `user` owns the
    ///         record. Available even while paused.
    function withdrawConsentFor(address user, uint256 consentId) external;

    // Administration

    /// @notice Halts granting (withdrawal stays open). Callable by PAUSER_ROLE.
    function pause() external;

    /// @notice Resumes granting. Callable by PAUSER_ROLE.
    function unpause() external;

    // View Functions

    /// @notice The gate: whether `user` has an active (not withdrawn, not expired) consent to
    ///         `recipient` for `purpose` covering **every** flag in `dataScopes`.
    /// @dev Returns false for `dataScopes == 0`. Subset semantics: granted scopes must be a
    ///      superset of the requested ones.
    function isConsentActive(address user, address recipient, bytes32 purpose, uint256 dataScopes)
        external
        view
        returns (bool);

    /// @notice Full consent record for `consentId` (zeroed struct if it does not exist).
    function getConsent(uint256 consentId) external view returns (SharedStructs.ConsentRecord memory);

    /// @notice Id of the currently **active** consent for (user, recipient, purpose), or 0 if
    ///         none / withdrawn / expired.
    function getActiveConsentId(address user, address recipient, bytes32 purpose) external view returns (uint256);

    /// @notice Total number of consent records ever created.
    function getConsentCount() external view returns (uint256);

    /// @notice Number of consent records ever created by `user`.
    function getUserConsentCount(address user) external view returns (uint256);
}
