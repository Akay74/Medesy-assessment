const { ethers } = require('ethers');

/**
 * Canonical reason codes for the CarePointsLedger.
 *
 * The contract treats reasons as opaque bytes32 — this registry is the
 * off-chain source of truth for what they mean, shared with the main backend
 * via docs/backend-integration-spec.md. Extend by appending; never remove or
 * repurpose a code (anchored ledger entries reference these values forever).
 */
const EARN_REASONS = {
    // Users — Care Points
    MEDICATION_ADHERENCE: ethers.id('MEDICATION_ADHERENCE'),
    FOLLOW_UP_COMPLETED: ethers.id('FOLLOW_UP_COMPLETED'),
    PREVENTIVE_SCREENING: ethers.id('PREVENTIVE_SCREENING'),
    DAILY_CARE_PARTICIPATION: ethers.id('DAILY_CARE_PARTICIPATION'),
    CARE_PLAN_COMPLETED: ethers.id('CARE_PLAN_COMPLETED'),
    // Providers — growth incentives
    PROVIDER_REFERRAL: ethers.id('PROVIDER_REFERRAL'),
    COMMUNITY_ONBOARDING: ethers.id('COMMUNITY_ONBOARDING'),
    PARTNER_RECRUITMENT: ethers.id('PARTNER_RECRUITMENT'),
    CARE_COORDINATION: ethers.id('CARE_COORDINATION')
};

const REDEEM_REASONS = {
    CONSULTATION_DISCOUNT: ethers.id('CONSULTATION_DISCOUNT'),
    PHARMACY_DISCOUNT: ethers.id('PHARMACY_DISCOUNT'),
    LAB_DISCOUNT: ethers.id('LAB_DISCOUNT'),
    SERVICE_PAYMENT: ethers.id('SERVICE_PAYMENT')
};

/** Resolve an earn reason name to its bytes32 code. */
function earnReasonCode(name) {
    const code = EARN_REASONS[name];
    if (code === undefined) {
        throw new Error(`Unknown earn reason '${name}'. Allowed: ${Object.keys(EARN_REASONS).join(', ')}`);
    }
    return code;
}

/** Resolve a redeem reason name to its bytes32 code. */
function redeemReasonCode(name) {
    const code = REDEEM_REASONS[name];
    if (code === undefined) {
        throw new Error(`Unknown redeem reason '${name}'. Allowed: ${Object.keys(REDEEM_REASONS).join(', ')}`);
    }
    return code;
}

module.exports = { EARN_REASONS, REDEEM_REASONS, earnReasonCode, redeemReasonCode };
