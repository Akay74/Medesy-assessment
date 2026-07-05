const { ethers } = require('ethers');

/**
 * ConsentService - dev-harness smoke-test client for ConsentSystem.
 *
 * Grants/withdraws consent on behalf of users via the relayer (`*For`
 * functions, RELAYER_ROLE) and exposes the `isConsentActive` gate. The
 * production integration — the Context Engine gating every context hand-off
 * on this check — lives in the main backend codebase; this service exists so
 * the flow can be exercised end-to-end from this repo.
 */
class ConsentService {
    constructor(contractAddress, contractABI, providerUrl, relayerPrivateKey) {
        this.provider = new ethers.JsonRpcProvider(providerUrl);
        this.relayerWallet = new ethers.Wallet(relayerPrivateKey, this.provider);
        this.contract = new ethers.Contract(contractAddress, contractABI, this.relayerWallet);
    }

    /**
     * Grant consent on behalf of a user.
     * @param {string} userAddress - who the consent is attributed to
     * @param {string} recipientAddress - provider wallet receiving the consent
     * @param {string} purpose - bytes32 purpose code (see src/lib/consent.js)
     * @param {bigint} dataScopes - scope bitmask (see src/lib/consent.js)
     * @param {number} [expiresAt=0] - unix expiry; 0 = until withdrawn
     */
    async grantConsent(userAddress, recipientAddress, purpose, dataScopes, expiresAt = 0) {
        try {
            const tx = await this.contract.grantConsentFor(userAddress, recipientAddress, purpose, dataScopes, expiresAt);
            const receipt = await tx.wait();
            // consentId from the ConsentGranted event in this receipt
            const granted = receipt.logs
                .map((log) => { try { return this.contract.interface.parseLog(log); } catch { return null; } })
                .find((parsed) => parsed && parsed.name === 'ConsentGranted');
            return {
                success: true,
                consentId: granted ? granted.args.consentId.toString() : null,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber
            };
        } catch (error) {
            console.error('Failed to grant consent:', error.message);
            return { success: false, error: error.message };
        }
    }

    /** Withdraw a user's consent on their behalf (reverts unless they own it). */
    async withdrawConsent(userAddress, consentId) {
        try {
            const tx = await this.contract.withdrawConsentFor(userAddress, consentId);
            const receipt = await tx.wait();
            return { success: true, txHash: receipt.hash, blockNumber: receipt.blockNumber };
        } catch (error) {
            console.error('Failed to withdraw consent:', error.message);
            return { success: false, error: error.message };
        }
    }

    /** The gate: active, unexpired consent covering every requested scope flag. */
    async isConsentActive(userAddress, recipientAddress, purpose, dataScopes) {
        return this.contract.isConsentActive(userAddress, recipientAddress, purpose, dataScopes);
    }

    /** Full consent record (zeroed struct if the id doesn't exist). */
    async getConsent(consentId) {
        const record = await this.contract.getConsent(consentId);
        return {
            user: record.user,
            recipient: record.recipient,
            purpose: record.purpose,
            dataScopes: record.dataScopes.toString(),
            grantedAt: Number(record.grantedAt),
            expiresAt: Number(record.expiresAt),
            withdrawnAt: Number(record.withdrawnAt)
        };
    }
}

module.exports = ConsentService;
