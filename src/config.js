require('dotenv').config();

module.exports = {
    // Blockchain Configuration
    NETWORK: process.env.NETWORK || 'polygon-amoy', // Polygon testnet
    RPC_URL: process.env.RPC_URL || 'https://rpc-amoy.polygon.technology',
    
    // Contract Configuration
    CONTRACT_ADDRESS: process.env.CONTRACT_ADDRESS,
    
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
    }
};