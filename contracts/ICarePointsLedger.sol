// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./errors.sol";

/**
 * @title ICarePointsLedger
 * @notice Interface for the on-chain Care Points ledger — transparent, auditable,
 *         non-manipulable reward points for users (medication adherence, follow-up
 *         completion, screenings, care-plan completion) and providers (onboarding,
 *         recruitment, care coordination).
 * @dev Design decisions (settled before implementation, recorded here):
 *      - **Pure points ledger, no token.** Points are earned and redeemed
 *        (spent on services, platform-internal); they are not claimable ERC-20
 *        tokens. Referral token commissions remain in `ReferralSystem`.
 *      - **One ledger for users and providers**, distinguished by the `reason`
 *        code on each entry — the canonical reason registry lives off-chain
 *        (src/lib/points.js). Reason codes are opaque bytes32 on-chain.
 *      - **Append-only, no clawback.** There is no admin path to reduce a
 *        balance outside redemption — mirroring the suite's non-manipulable
 *        guarantee. Fraud is remediated off-chain (stop future earning; the
 *        off-chain layer is the source of truth for service delivery).
 *      - **Redemption is `whenNotPaused` — a deliberate deviation from
 *        `claimRewards`' pause exemption.** Referral claims stay open while
 *        paused because they withdraw solvency-backed tokens the user is owed.
 *        Here, with no clawback, pausing is the ONLY containment tool if the
 *        REWARD_ROLE key is compromised and mints fraudulent points: a pause
 *        must freeze both earning and spending until roles are re-keyed.
 *      - Per-account invariant: balance == totalEarned - totalRedeemed.
 */
interface ICarePointsLedger is GenericErrors {
    // Events

    /// @notice Emitted when points are earned (single or per batch item).
    /// @param account Who earned the points (user or provider wallet).
    /// @param amount Points credited.
    /// @param reason Opaque reason code (e.g. keccak of "MEDICATION_ADHERENCE").
    /// @param newBalance Running balance after this credit (saves indexers a call).
    event PointsEarned(address indexed account, uint256 amount, bytes32 indexed reason, uint256 newBalance);

    /// @notice Emitted when points are redeemed (spent on a service).
    /// @param account Whose points were spent.
    /// @param amount Points debited.
    /// @param reason Opaque reason code (e.g. keccak of "CONSULTATION_DISCOUNT").
    /// @param newBalance Running balance after this debit.
    event PointsRedeemed(address indexed account, uint256 amount, bytes32 indexed reason, uint256 newBalance);

    /// @notice Emitted when the maximum batch size is changed by admin.
    event MaxBatchSizeUpdated(uint256 oldSize, uint256 newSize);

    // Earning (REWARD_ROLE — the backend reward engine calculates off-chain, settles here)

    /// @notice Credits `amount` points to `account` for `reason`.
    function earnPoints(address account, uint256 amount, bytes32 reason) external;

    /// @notice Credits points to multiple accounts in one transaction. Fail-fast:
    ///         any zero amount/address/reason reverts the whole batch.
    function batchEarnPoints(address[] calldata accounts, uint256[] calldata amounts, bytes32[] calldata reasons) external;

    // Redemption

    /// @notice Redeems the caller's own points. Callable by VERIFIED_ROLE (vetted
    ///         self-custody addresses); reverts InsufficientPoints if overdrawn.
    function redeemPoints(uint256 amount, bytes32 reason) external;

    /// @notice Redeems on behalf of `account` (user-initiated, backend-relayed).
    ///         Callable by RELAYER_ROLE.
    function redeemPointsFor(address account, uint256 amount, bytes32 reason) external;

    // Administration

    /// @notice Halts earning AND redemption — with no clawback, pause is the fraud-
    ///         containment tool, so it must freeze spending too. Callable by PAUSER_ROLE.
    function pause() external;

    /// @notice Resumes operations. Callable by PAUSER_ROLE.
    function unpause() external;

    /// @notice Updates the maximum allowed batch size. Callable by DEFAULT_ADMIN_ROLE.
    function setMaxBatchSize(uint256 newSize) external;

    // View Functions

    /// @notice Current spendable points balance of `account`.
    function getPointsBalance(address account) external view returns (uint256);

    /// @notice Lifetime points earned by `account`.
    function getTotalEarned(address account) external view returns (uint256);

    /// @notice Lifetime points redeemed by `account`.
    function getTotalRedeemed(address account) external view returns (uint256);

    /// @notice Current maximum batch size.
    function getMaxBatchSize() external view returns (uint256);
}
