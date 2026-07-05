const { ethers } = require('ethers');

/**
 * Canonical purpose codes and data-scope flags for the ConsentSystem.
 *
 * The contract treats both as opaque (bytes32 code / uint256 bitmask) — this
 * registry is the off-chain source of truth for what they mean, shared with
 * the main backend via docs/backend-integration-spec.md. Extend by appending;
 * never renumber an existing flag (anchored consents reference these values
 * forever).
 */
const PURPOSES = {
    CONSULTATION: ethers.id('CONSULTATION'),
    REFERRAL: ethers.id('REFERRAL'),
    PHARMACY_FULFILMENT: ethers.id('PHARMACY_FULFILMENT'),
    LAB_PROCESSING: ethers.id('LAB_PROCESSING'),
    CARE_COORDINATION: ethers.id('CARE_COORDINATION')
};

const SCOPES = {
    MEDICAL_HISTORY: 1n << 0n,
    LAB_RESULTS: 1n << 1n,
    PRESCRIPTIONS: 1n << 2n,
    RECOVERY_UPDATES: 1n << 3n,
    BEHAVIOURAL_CONTEXT: 1n << 4n,
    LIFE_CONTEXT: 1n << 5n
};

/** Combine scope names (e.g. ['MEDICAL_HISTORY','LAB_RESULTS']) into a bitmask. */
function scopeMask(scopeNames) {
    return scopeNames.reduce((mask, name) => {
        const flag = SCOPES[name];
        if (flag === undefined) {
            throw new Error(`Unknown scope '${name}'. Allowed: ${Object.keys(SCOPES).join(', ')}`);
        }
        return mask | flag;
    }, 0n);
}

/** Resolve a purpose name (e.g. 'CONSULTATION') to its bytes32 code. */
function purposeCode(purposeName) {
    const code = PURPOSES[purposeName];
    if (code === undefined) {
        throw new Error(`Unknown purpose '${purposeName}'. Allowed: ${Object.keys(PURPOSES).join(', ')}`);
    }
    return code;
}

module.exports = { PURPOSES, SCOPES, scopeMask, purposeCode };
