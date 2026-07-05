const { ethers } = require('ethers');

/**
 * RelayerService - submits anchoring transactions to MedesyActivityTracker.
 *
 * The relayer wallet holds RELAYER_ROLE and anchors via the on-behalf `*For`
 * functions, passing the real user's address. The relayer pays gas (gasless for
 * users) AND each proof is attributed on-chain to the user — correct per-user
 * attribution, no caveat. (The contract's self-service entrypoints still exist
 * for users who want to submit their own transactions directly.)
 */
class RelayerService {
    constructor(contractAddress, contractABI, providerUrl, relayerPrivateKey) {
        this.provider = new ethers.JsonRpcProvider(providerUrl);
        this.relayerWallet = new ethers.Wallet(relayerPrivateKey, this.provider);
        this.contract = new ethers.Contract(
            contractAddress,
            contractABI,
            this.relayerWallet
        );

        console.log(`Relayer initialized: ${this.relayerWallet.address}`);
    }

    /**
     * Anchor a single activity hash on behalf of a user.
     * @param {string} userAddress - address the proof is attributed to
     * @param {string} activityHash - bytes32 keccak-256 hash (non-zero, globally unique)
     */
    async anchorActivity(userAddress, activityHash) {
        try {
            console.log(`Anchoring activity for ${userAddress}: ${activityHash}`);
            const tx = await this.contract.anchorActivityFor(userAddress, activityHash);
            console.log(`Transaction sent: ${tx.hash}`);

            const receipt = await tx.wait();
            console.log(`Transaction confirmed in block ${receipt.blockNumber}`);

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString(),
                activityHash
            };
        } catch (error) {
            console.error(`Failed to anchor activity:`, error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * Anchor multiple activity hashes for a user in one transaction.
     * @param {string} userAddress
     * @param {string[]} activityHashes - up to getMaxBatchSize() (hard cap 30), all distinct
     */
    async anchorActivityBatch(userAddress, activityHashes) {
        try {
            console.log(`Anchoring batch of ${activityHashes.length} activities for ${userAddress}`);
            const tx = await this.contract.anchorActivityBatchFor(userAddress, activityHashes);
            const receipt = await tx.wait();

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString(),
                count: activityHashes.length
            };
        } catch (error) {
            console.error(`Failed to anchor batch:`, error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * Anchor a one-time identity commitment hash for a user. A second call for
     * the same user reverts with IdentityAlreadySet.
     * @param {string} userAddress
     * @param {string} identityHash - bytes32 keccak-256 hash (non-zero)
     */
    async anchorIdentity(userAddress, identityHash) {
        try {
            const tx = await this.contract.anchorIdentityFor(userAddress, identityHash);
            const receipt = await tx.wait();

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString(),
                identityHash
            };
        } catch (error) {
            console.error(`Failed to anchor identity:`, error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * Anchor an internal audit-event hash (care-plan edit, referral edit, …).
     * Separate on-chain registry from user activities.
     * @param {string} actorAddress - who performed the operational action
     * @param {string} auditHash - bytes32 keccak-256 hash from hashAuditEvent()
     */
    async anchorAudit(actorAddress, auditHash) {
        try {
            const tx = await this.contract.anchorAuditFor(actorAddress, auditHash);
            const receipt = await tx.wait();

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString(),
                auditHash
            };
        } catch (error) {
            console.error(`Failed to anchor audit event:`, error.message);
            return { success: false, error: error.message };
        }
    }

    /** Relayer's native-token balance (used to fund gas). */
    async getBalance() {
        const balance = await this.provider.getBalance(this.relayerWallet.address);
        return ethers.formatEther(balance);
    }

    /** Estimate gas for a single on-behalf anchorActivity call. */
    async estimateGas(userAddress, activityHash) {
        try {
            const gasEstimate = await this.contract.anchorActivityFor.estimateGas(userAddress, activityHash);
            return gasEstimate.toString();
        } catch (error) {
            console.error('Gas estimation failed:', error.message);
            return null;
        }
    }
}

module.exports = RelayerService;
