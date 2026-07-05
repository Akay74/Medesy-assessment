const { ethers } = require('ethers');

/**
 * PointsService - dev-harness smoke-test client for CarePointsLedger.
 *
 * In this harness one key exercises both earning (REWARD_ROLE) and on-behalf
 * redemption (RELAYER_ROLE) — grant it both roles on the testnet deployment.
 * Production separates these keys (see docs/backend-integration-spec.md); the
 * real integration lives in the main backend codebase.
 */
class PointsService {
    constructor(contractAddress, contractABI, providerUrl, signerPrivateKey) {
        this.provider = new ethers.JsonRpcProvider(providerUrl);
        this.signer = new ethers.Wallet(signerPrivateKey, this.provider);
        this.contract = new ethers.Contract(contractAddress, contractABI, this.signer);
    }

    /** Credit points (REWARD_ROLE path). `reason` is a bytes32 code from src/lib/points.js. */
    async earnPoints(accountAddress, amount, reason) {
        try {
            const tx = await this.contract.earnPoints(accountAddress, amount, reason);
            const receipt = await tx.wait();
            return { success: true, txHash: receipt.hash, blockNumber: receipt.blockNumber };
        } catch (error) {
            console.error('Failed to earn points:', error.message);
            return { success: false, error: error.message };
        }
    }

    /** Redeem points on behalf of an account (RELAYER_ROLE path, user-initiated). */
    async redeemPoints(accountAddress, amount, reason) {
        try {
            const tx = await this.contract.redeemPointsFor(accountAddress, amount, reason);
            const receipt = await tx.wait();
            return { success: true, txHash: receipt.hash, blockNumber: receipt.blockNumber };
        } catch (error) {
            console.error('Failed to redeem points:', error.message);
            return { success: false, error: error.message };
        }
    }

    /** The docs' reward ledger view: earned, redeemed, current balance. */
    async getLedger(accountAddress) {
        const [balance, totalEarned, totalRedeemed] = await Promise.all([
            this.contract.getPointsBalance(accountAddress),
            this.contract.getTotalEarned(accountAddress),
            this.contract.getTotalRedeemed(accountAddress)
        ]);
        return {
            balance: balance.toString(),
            totalEarned: totalEarned.toString(),
            totalRedeemed: totalRedeemed.toString()
        };
    }
}

module.exports = PointsService;
