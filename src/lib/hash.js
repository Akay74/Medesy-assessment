const { ethers } = require('ethers');
const crypto = require('crypto');

/**
 * Build the bytes32 activity hash that gets anchored on-chain.
 *
 * The blockchain stores only this fingerprint; the full activity object stays
 * off-chain. A monotonic field (timestamp + nonce) is folded in so repeated
 * activities of the same type produce distinct, non-zero hashes (the contract
 * rejects the zero hash and does not de-duplicate activities).
 *
 * @param {Object} activity - off-chain activity record
 * @returns {string} bytes32 keccak-256 hash
 */
function hashActivity(activity) {
    const canonical = JSON.stringify({
        userId: activity.userId,
        activityType: activity.activityType,
        points: activity.points ?? null,
        timestamp: activity.timestamp,
        nonce: activity.nonce
    });
    return ethers.id(canonical); // keccak256(toUtf8Bytes(canonical)) -> 0x… 32 bytes
}

/**
 * Build the bytes32 identity commitment hash. Anchored at most once per address.
 * @param {Object} identity - off-chain identity payload
 * @returns {string} bytes32 keccak-256 hash
 */
function hashIdentity(identity) {
    return ethers.id(JSON.stringify(identity));
}

/**
 * Build the bytes32 audit hash for an internal operational action (care-plan
 * edit, referral edit, consent-withdrawal reason, …). Anchored on-chain via
 * `anchorAuditFor` into a registry separate from user activities.
 *
 * Canonical field order is part of the hash — never reorder. `previousStateHash`
 * / `newStateHash` chain each edit to the record state before and after it, so
 * the full edit history of a record is independently verifiable. The exact
 * serialized payload must be persisted off-chain with the tx hash, or the
 * proof is unverifiable later.
 *
 * @param {Object} audit - off-chain audit record
 * @param {string} audit.actor - who performed the action (staff/provider/system id)
 * @param {string} audit.action - e.g. 'CARE_PLAN_UPDATED', 'REFERRAL_EDITED', 'CONSENT_WITHDRAWN'
 * @param {string} audit.subjectId - whose record was affected (off-chain id, not PII)
 * @param {string|null} audit.reason - why (or null)
 * @param {string|null} audit.previousStateHash - hash of the record state before (or null)
 * @param {string|null} audit.newStateHash - hash of the record state after (or null)
 * @param {number} audit.timestamp
 * @param {string} audit.nonce - from generateNonce()
 * @returns {string} bytes32 keccak-256 hash
 */
function hashAuditEvent(audit) {
    const canonical = JSON.stringify({
        actor: audit.actor,
        action: audit.action,
        subjectId: audit.subjectId,
        reason: audit.reason ?? null,
        previousStateHash: audit.previousStateHash ?? null,
        newStateHash: audit.newStateHash ?? null,
        timestamp: audit.timestamp,
        nonce: audit.nonce
    });
    return ethers.id(canonical);
}

/**
 * 128-bit CSPRNG nonce (hex) folded into every activity payload.
 *
 * Anchored hashes are globally unique on-chain, so a nonce collision surfaces
 * as a failed anchor for a legitimate activity. Math.random() is not
 * cryptographically secure and its small effective space invites birthday
 * collisions at scale; 128 random bits make collisions practically impossible.
 *
 * @returns {string} 32 lowercase hex characters
 */
function generateNonce() {
    return crypto.randomBytes(16).toString('hex');
}

module.exports = { hashActivity, hashIdentity, hashAuditEvent, generateNonce };
