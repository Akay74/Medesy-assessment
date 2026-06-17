/**
 * ABI subset for the deployed contracts. Kept in one place so the API server
 * (src/index.js) and integration scripts (scripts/test-flow.js) stay in sync.
 *
 * Must match contracts/MedesyActivityTracker.sol exactly. The contract anchors
 * activity/identity hashes for `msg.sender` — there is NO anchor-on-behalf-of
 * function. Because the backend submits via a single relayer wallet, every
 * anchor is attributed on-chain to the RELAYER address, not the end user.
 * Read queries below must therefore use the relayer's address, not a per-user
 * wallet. See README / CLAUDE.md for the attribution caveat.
 */
const ACTIVITY_TRACKER_ABI = [
    "function anchorActivity(bytes32 activityHash) external",
    "function anchorActivityBatch(bytes32[] activityHashes) external",
    "function anchorIdentity(bytes32 identityHash) external",
    "function getActivityCount(address user) external view returns (uint256)",
    "function getActivities(address user, uint256 startIndex, uint256 endIndex) external view returns (tuple(uint256 timestamp, bytes32 activityHash)[])",
    "function getIdentityAnchor(address user) external view returns (tuple(bytes32 identityHash, uint256 timestamp, bool isSet))",
    "function getMaxBatchSize() external view returns (uint256)",
    "event ActivityAnchored(address indexed user, bytes32 indexed activityHash, uint256 timestamp)",
    "event BatchActivityAnchored(address indexed user, bytes32[] activityHashes, uint256 timestamp)",
    "event IdentityAnchored(address indexed user, bytes32 indexed identityHash, uint256 timestamp)"
];

module.exports = { ACTIVITY_TRACKER_ABI };
