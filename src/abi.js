/**
 * ABI subset for the deployed contracts. Kept in one place so the API server
 * (src/index.js) and integration scripts (scripts/test-flow.js) stay in sync.
 *
 * Must match contracts/MedesyActivityTracker.sol. The backend relayer holds
 * RELAYER_ROLE and anchors via the on-behalf `*For` functions, so each proof
 * is attributed on-chain to the real user (not the relayer). Activity history
 * is read from `ActivityAnchored` event logs — there is no on-chain getter for
 * the list (only a per-user count + a global hash-uniqueness check).
 */
const ACTIVITY_TRACKER_ABI = [
    // on-behalf anchoring (relayer, attributes to `user`)
    "function anchorActivityFor(address user, bytes32 activityHash) external",
    "function anchorActivityBatchFor(address user, bytes32[] activityHashes) external",
    "function anchorIdentityFor(address user, bytes32 identityHash) external",
    // audit anchoring (relayer-only, separate registry from activities)
    "function anchorAuditFor(address actor, bytes32 auditHash) external",
    "function anchorAuditBatchFor(address actor, bytes32[] auditHashes) external",
    // self-service anchoring (msg.sender)
    "function anchorActivity(bytes32 activityHash) external",
    "function anchorActivityBatch(bytes32[] activityHashes) external",
    "function anchorIdentity(bytes32 identityHash) external",
    // views
    "function getActivityCount(address user) external view returns (uint256)",
    "function isActivityAnchored(bytes32 activityHash) external view returns (bool)",
    "function getAuditCount(address actor) external view returns (uint256)",
    "function isAuditAnchored(bytes32 auditHash) external view returns (bool)",
    "function getIdentityAnchor(address user) external view returns (tuple(bytes32 identityHash, uint256 timestamp, bool isSet))",
    "function getMaxBatchSize() external view returns (uint256)",
    // events
    "event ActivityAnchored(address indexed user, bytes32 indexed activityHash, uint256 timestamp)",
    "event IdentityAnchored(address indexed user, bytes32 indexed identityHash, uint256 timestamp)",
    "event AuditAnchored(address indexed actor, bytes32 indexed auditHash, uint256 timestamp)"
];

/**
 * Must match contracts/ConsentSystem.sol. The relayer grants/withdraws on
 * behalf of users via the `*For` functions; `isConsentActive` is the gate the
 * backend checks before releasing any context to a participant. History is
 * read from ConsentGranted/ConsentWithdrawn event logs.
 */
const CONSENT_SYSTEM_ABI = [
    // on-behalf (relayer, attributes to `user`)
    "function grantConsentFor(address user, address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt) external returns (uint256)",
    "function withdrawConsentFor(address user, uint256 consentId) external",
    // self-service (msg.sender)
    "function grantConsent(address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt) external returns (uint256)",
    "function withdrawConsent(uint256 consentId) external",
    // views
    "function isConsentActive(address user, address recipient, bytes32 purpose, uint256 dataScopes) external view returns (bool)",
    "function getConsent(uint256 consentId) external view returns (tuple(address user, uint64 grantedAt, address recipient, uint64 expiresAt, uint64 withdrawnAt, bytes32 purpose, uint256 dataScopes))",
    "function getActiveConsentId(address user, address recipient, bytes32 purpose) external view returns (uint256)",
    "function getConsentCount() external view returns (uint256)",
    "function getUserConsentCount(address user) external view returns (uint256)",
    // events
    "event ConsentGranted(uint256 indexed consentId, address indexed user, address indexed recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt)",
    "event ConsentWithdrawn(uint256 indexed consentId, address indexed user, address indexed recipient, bytes32 purpose)"
];

/**
 * Must match contracts/CarePointsLedger.sol. Pure points ledger (no token):
 * REWARD_ROLE credits, redemption spends points on services. Append-only —
 * no clawback exists; history from PointsEarned/PointsRedeemed events.
 */
const CARE_POINTS_ABI = [
    // earning (REWARD_ROLE)
    "function earnPoints(address account, uint256 amount, bytes32 reason) external",
    "function batchEarnPoints(address[] accounts, uint256[] amounts, bytes32[] reasons) external",
    // redemption (RELAYER_ROLE on-behalf / VERIFIED_ROLE self)
    "function redeemPointsFor(address account, uint256 amount, bytes32 reason) external",
    "function redeemPoints(uint256 amount, bytes32 reason) external",
    // views
    "function getPointsBalance(address account) external view returns (uint256)",
    "function getTotalEarned(address account) external view returns (uint256)",
    "function getTotalRedeemed(address account) external view returns (uint256)",
    "function getMaxBatchSize() external view returns (uint256)",
    // events
    "event PointsEarned(address indexed account, uint256 amount, bytes32 indexed reason, uint256 newBalance)",
    "event PointsRedeemed(address indexed account, uint256 amount, bytes32 indexed reason, uint256 newBalance)"
];

module.exports = { ACTIVITY_TRACKER_ABI, CONSENT_SYSTEM_ABI, CARE_POINTS_ABI };
