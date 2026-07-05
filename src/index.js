const express = require('express');
const WalletService = require('./services/WalletService');
const RelayerService = require('./services/RelayerService');
const ActivityService = require('./services/ActivityService');
const { hashActivity, hashIdentity, generateNonce } = require('./lib/hash');
const { ACTIVITY_TRACKER_ABI } = require('./abi');
const config = require('./config');

// Initialize services
const walletService = new WalletService();
const relayerService = new RelayerService(
    config.CONTRACT_ADDRESS,
    ACTIVITY_TRACKER_ABI,
    config.RPC_URL,
    config.RELAYER_PRIVATE_KEY
);
const activityService = new ActivityService(
    config.CONTRACT_ADDRESS,
    ACTIVITY_TRACKER_ABI,
    config.RPC_URL
);

// Express
const app = express();
app.use(express.json());

// API Endpoints

/**
 * Create new user (generates a deterministic off-chain wallet)
 * POST /users
 * Body: { userId: string, name: string }
 */
app.post('/users', (req, res) => {
    try {
        const { userId, name } = req.body;

        if (!userId) {
            return res.status(400).json({ error: 'userId is required' });
        }

        const wallet = walletService.generateWallet(userId);

        res.json({
            success: true,
            user: {
                userId,
                name,
                walletAddress: wallet.address,
                createdAt: wallet.createdAt
            }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * Record (anchor) a user activity on-chain as a hash.
 * POST /activity
 * Body: { userId: string, activityType: string, points?: number }
 *
 * The full activity object stays off-chain; only its keccak-256 hash is
 * anchored. The relayer anchors on behalf of the user, so the proof is
 * attributed on-chain to the user's wallet.
 */
app.post('/activity', async (req, res) => {
    try {
        const { userId, activityType, points } = req.body;

        if (!userId || !activityType) {
            return res.status(400).json({ error: 'userId and activityType required' });
        }

        // Validate at the boundary: only known activity types may be anchored,
        // so arbitrary strings never become legitimate-looking on-chain proofs.
        const typeKey = String(activityType).toUpperCase();
        if (!(typeKey in config.POINTS)) {
            return res.status(400).json({
                error: `Unknown activityType '${activityType}'. Allowed: ${Object.keys(config.POINTS).join(', ')}`
            });
        }

        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found. Create user first.' });
        }

        // Build the off-chain activity record and its on-chain fingerprint.
        const activity = {
            userId,
            activityType,
            points: points ?? config.POINTS[typeKey],
            timestamp: Date.now(),
            nonce: generateNonce()
        };
        const activityHash = hashActivity(activity);

        const result = await relayerService.anchorActivity(wallet.address, activityHash);

        res.json({
            success: result.success,
            activity: { ...activity, walletAddress: wallet.address, activityHash },
            transaction: result
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * Anchor a one-time identity commitment hash.
 * POST /identity
 * Body: { userId: string, identity: object }
 */
app.post('/identity', async (req, res) => {
    try {
        const { userId, identity } = req.body;

        if (!userId || !identity) {
            return res.status(400).json({ error: 'userId and identity required' });
        }

        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found. Create user first.' });
        }

        const identityHash = hashIdentity(identity);
        const result = await relayerService.anchorIdentity(wallet.address, identityHash);

        res.json({ success: result.success, identityHash, transaction: result });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * Get anchored activity history for a user.
 * GET /users/:userId/activities
 *
 * Count comes from the on-chain counter; the list is reconstructed from
 * ActivityAnchored event logs filtered by the user's wallet.
 */
app.get('/users/:userId/activities', async (req, res) => {
    try {
        const { userId } = req.params;

        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found' });
        }

        const count = await activityService.getActivityCount(wallet.address);
        const activities = await activityService.getActivities(wallet.address);

        res.json({ success: true, userId, count, activities });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Start server (only when run directly — tests require() the app without binding a port)
if (require.main === module) {
    const PORT = config.PORT;
    app.listen(PORT, () => {
        console.log(`Activity Tracker API running on port ${PORT}`);
        console.log(`Network: ${config.NETWORK}`);
        console.log(`Contract: ${config.CONTRACT_ADDRESS}`);
    });
}

module.exports = app;
