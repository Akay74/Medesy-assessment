const { ethers } = require('ethers');

/**
 * ActivityService - read-only on-chain queries against MedesyActivityTracker.
 *
 * The contract has no points/ranks and no on-chain activity list. It exposes a
 * per-user count and a global hash-uniqueness check; full history is read from
 * `ActivityAnchored` event logs. Read-only, so no gas cost.
 *
 * Pass the user's own wallet address here — the relayer anchors via the
 * on-behalf `*For` functions, so proofs are attributed to the user.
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

    /** Total number of activities attributed to `address`. */
    async getActivityCount(address) {
        const count = await this.contract.getActivityCount(address);
        return Number(count);
    }

    /** Whether a specific hash has ever been anchored (global uniqueness). */
    async isActivityAnchored(activityHash) {
        return this.contract.isActivityAnchored(activityHash);
    }

    /**
     * Activity history for `address`, reconstructed from ActivityAnchored events.
     * @param {string} address
     * @param {number} [fromBlock=0]
     * @returns {Array<{activityHash:string, timestamp:number, date:string, blockNumber:number, txHash:string}>}
     */
    async getActivities(address, fromBlock = 0) {
        const filter = this.contract.filters.ActivityAnchored(address);
        const logs = await this.contract.queryFilter(filter, fromBlock, 'latest');
        return logs.map((log) => ({
            activityHash: log.args.activityHash,
            timestamp: Number(log.args.timestamp),
            date: new Date(Number(log.args.timestamp) * 1000).toISOString(),
            blockNumber: log.blockNumber,
            txHash: log.transactionHash
        }));
    }

    /** Total number of audit events attributed to `actor`. */
    async getAuditCount(actor) {
        const count = await this.contract.getAuditCount(actor);
        return Number(count);
    }

    /** Whether a specific audit hash has ever been anchored. */
    async isAuditAnchored(auditHash) {
        return this.contract.isAuditAnchored(auditHash);
    }

    /**
     * Audit-event history for `actor`, reconstructed from AuditAnchored events.
     * @param {string} actor
     * @param {number} [fromBlock=0]
     */
    async getAuditEvents(actor, fromBlock = 0) {
        const filter = this.contract.filters.AuditAnchored(actor);
        const logs = await this.contract.queryFilter(filter, fromBlock, 'latest');
        return logs.map((log) => ({
            auditHash: log.args.auditHash,
            timestamp: Number(log.args.timestamp),
            date: new Date(Number(log.args.timestamp) * 1000).toISOString(),
            blockNumber: log.blockNumber,
            txHash: log.transactionHash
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
