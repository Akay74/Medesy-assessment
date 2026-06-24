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
    // self-service anchoring (msg.sender)
    "function anchorActivity(bytes32 activityHash) external",
    "function anchorActivityBatch(bytes32[] activityHashes) external",
    "function anchorIdentity(bytes32 identityHash) external",
    // views
    "function getActivityCount(address user) external view returns (uint256)",
    "function isActivityAnchored(bytes32 activityHash) external view returns (bool)",
    "function getIdentityAnchor(address user) external view returns (tuple(bytes32 identityHash, uint256 timestamp, bool isSet))",
    "function getMaxBatchSize() external view returns (uint256)",
    // events
    "event ActivityAnchored(address indexed user, bytes32 indexed activityHash, uint256 timestamp)",
    "event IdentityAnchored(address indexed user, bytes32 indexed identityHash, uint256 timestamp)"
];

module.exports = { ACTIVITY_TRACKER_ABI };
