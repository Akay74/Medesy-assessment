require('dotenv').config();

module.exports = {
    // Blockchain Configuration — Base (Ethereum L2, OP Stack).
    // Defaults target Base Sepolia (staging); production sets NETWORK=base and
    // RPC_URL=https://mainnet.base.org via the environment.
    NETWORK: process.env.NETWORK || 'base-sepolia',
    RPC_URL: process.env.RPC_URL || 'https://sepolia.base.org',
    
    // Contract Configuration
    CONTRACT_ADDRESS: process.env.CONTRACT_ADDRESS,
    CONSENT_CONTRACT_ADDRESS: process.env.CONSENT_CONTRACT_ADDRESS,
    CARE_POINTS_CONTRACT_ADDRESS: process.env.CARE_POINTS_CONTRACT_ADDRESS,
    
    // Relayer Configuration
    RELAYER_PRIVATE_KEY: process.env.RELAYER_PRIVATE_KEY,
    
    // Wallet Generation
    WALLET_SECRET: process.env.WALLET_SECRET,
    
    // API Configuration
    PORT: process.env.PORT || 3000,

    // Off-chain activity metadata. These are NOT stored on-chain — the contract
    // only stores an opaque activity hash. `points` is folded into the hashed
    // payload as part of the activity fingerprint; any scoring/ranking lives
    // off-chain. Used to validate activityType and supply a default weight.
    POINTS: {
        LOGIN: 5,
        APPOINTMENT_CREATED: 20,
        APPOINTMENT_FULFILLED: 10,
        ARTICLES_READ: 5,
        PRESCRIPTION_COLLECTED: 15
    },

    // Internal audit-trail action codes (see docs/backend-integration-spec.md).
    // Extend by appending; the code is folded into the anchored audit hash.
    AUDIT_ACTIONS: [
        'CARE_PLAN_UPDATED',
        'REFERRAL_EDITED',
        'CONSENT_WITHDRAWN'
    ]
};