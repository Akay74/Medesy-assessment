const { ethers } = require('ethers');

/**
 * ActivityService - read-only on-chain queries against MedesyActivityTracker.
 *
 * Replaces the former RankService: the current contract has NO points, scores,
 * or ranks. It stores append-only activity hashes and a one-time identity hash
 * per address. Read-only, so no gas cost.
 *
 * Note: pass the relayer address here, not a per-user wallet — anchors are
 * attributed to the relayer (see RelayerService attribution caveat).
 */
class ActivityService {
    constructor(contractAddress, contractABI, providerUrl) {
        this.provider = new ethers.JsonRpcProvider(providerUrl);
        this.contract = new ethers.Contract(
            contractAddress,
            contractABI,
            this.provider
        );
    }

    /** Total number of activities anchored by `address`. */
    async getActivityCount(address) {
        const count = await this.contract.getActivityCount(address);
        return Number(count);
    }

    /**
     * Paginated activities for `address`.
     * @returns {Array<{timestamp:number, activityHash:string, date:string}>}
     */
    async getActivities(address, startIndex = 0, endIndex) {
        if (endIndex === undefined) {
            endIndex = await this.getActivityCount(address);
        }
        if (endIndex <= startIndex) return [];

        const activities = await this.contract.getActivities(address, startIndex, endIndex);
        return activities.map((a) => ({
            timestamp: Number(a.timestamp),
            activityHash: a.activityHash,
            date: new Date(Number(a.timestamp) * 1000).toISOString()
        }));
    }

    /** Identity anchor record for `address` (identityHash, timestamp, isSet). */
    async getIdentityAnchor(address) {
        const anchor = await this.contract.getIdentityAnchor(address);
        return {
            identityHash: anchor.identityHash,
            timestamp: Number(anchor.timestamp),
            isSet: anchor.isSet,
            date: anchor.isSet ? new Date(Number(anchor.timestamp) * 1000).toISOString() : null
        };
    }
}

module.exports = ActivityService;
