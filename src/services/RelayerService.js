const { ethers } = require('ethers');

/**
 * RelayerService - submits anchoring transactions to MedesyActivityTracker.
 *
 * IMPORTANT (attribution caveat): the contract's anchorActivity/anchorIdentity
 * functions record for `msg.sender`. Because every call goes through this single
 * relayer wallet, all anchors are attributed on-chain to the relayer's address,
 * NOT to the individual user. The relayer pays gas (gasless for users), but
 * per-user on-chain attribution is lost. To attribute per user, the contract
 * would need a role-gated `anchorActivityFor(address user, ...)` function.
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

    /** Address that anchors are attributed to on-chain (the relayer). */
    get anchorAddress() {
        return this.relayerWallet.address;
    }

    /**
     * Anchor a single activity hash.
     * @param {string} activityHash - bytes32 keccak-256 hash (non-zero)
     */
    async anchorActivity(activityHash) {
        try {
            console.log(`Anchoring activity: ${activityHash}`);
            const tx = await this.contract.anchorActivity(activityHash);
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
     * Anchor multiple activity hashes in one transaction.
     * @param {string[]} activityHashes - up to getMaxBatchSize() (hard cap 30)
     */
    async anchorActivityBatch(activityHashes) {
        try {
            console.log(`Anchoring batch of ${activityHashes.length} activities`);
            const tx = await this.contract.anchorActivityBatch(activityHashes);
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
     * Anchor an identity commitment hash. Can only succeed once per address;
     * a second call reverts with IdentityAlreadySet.
     * @param {string} identityHash - bytes32 keccak-256 hash (non-zero)
     */
    async anchorIdentity(identityHash) {
        try {
            const tx = await this.contract.anchorIdentity(identityHash);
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

    /** Relayer's native-token balance (used to fund gas). */
    async getBalance() {
        const balance = await this.provider.getBalance(this.relayerWallet.address);
        return ethers.formatEther(balance);
    }

    /** Estimate gas for a single anchorActivity call. */
    async estimateGas(activityHash) {
        try {
            const gasEstimate = await this.contract.anchorActivity.estimateGas(activityHash);
            return gasEstimate.toString();
        } catch (error) {
            console.error('Gas estimation failed:', error.message);
            return null;
        }
    }
}

module.exports = RelayerService;
