const express = require('express');
const { ethers } = require('ethers');
const WalletService = require('./services/WalletService');
const RelayerService = require('./services/RelayerService');
const ActivityService = require('./services/ActivityService');
const ConsentService = require('./services/ConsentService');
const PointsService = require('./services/PointsService');
const { hashActivity, hashIdentity, hashAuditEvent, generateNonce } = require('./lib/hash');
const { scopeMask, purposeCode } = require('./lib/consent');
const { earnReasonCode, redeemReasonCode } = require('./lib/points');
const { ACTIVITY_TRACKER_ABI, CONSENT_SYSTEM_ABI, CARE_POINTS_ABI } = require('./abi');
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
// Consent endpoints activate only when a ConsentSystem deployment is configured.
const consentService = ethers.isAddress(config.CONSENT_CONTRACT_ADDRESS)
    ? new ConsentService(config.CONSENT_CONTRACT_ADDRESS, CONSENT_SYSTEM_ABI, config.RPC_URL, config.RELAYER_PRIVATE_KEY)
    : null;
// Points endpoints activate only when a CarePointsLedger deployment is configured.
// The harness key needs both REWARD_ROLE and RELAYER_ROLE on the testnet deployment.
const pointsService = ethers.isAddress(config.CARE_POINTS_CONTRACT_ADDRESS)
    ? new PointsService(config.CARE_POINTS_CONTRACT_ADDRESS, CARE_POINTS_ABI, config.RPC_URL, config.RELAYER_PRIVATE_KEY)
    : null;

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

/**
 * Anchor an internal audit event (care-plan edit, referral edit, …).
 * POST /audit
 * Body: { actorId, action, subjectId, reason?, previousStateHash?, newStateHash? }
 *
 * The full audit record stays off-chain; only its keccak-256 hash is anchored,
 * in a registry separate from user activities.
 */
app.post('/audit', async (req, res) => {
    try {
        const { actorId, action, subjectId, reason, previousStateHash, newStateHash } = req.body;

        if (!actorId || !action || !subjectId) {
            return res.status(400).json({ error: 'actorId, action and subjectId required' });
        }
        const actionKey = String(action).toUpperCase();
        if (!config.AUDIT_ACTIONS.includes(actionKey)) {
            return res.status(400).json({
                error: `Unknown audit action '${action}'. Allowed: ${config.AUDIT_ACTIONS.join(', ')}`
            });
        }

        const wallet = walletService.getWallet(actorId);
        if (!wallet) {
            return res.status(404).json({ error: 'Actor not found. Create user first.' });
        }

        const audit = {
            actor: actorId,
            action: actionKey,
            subjectId,
            reason: reason ?? null,
            previousStateHash: previousStateHash ?? null,
            newStateHash: newStateHash ?? null,
            timestamp: Date.now(),
            nonce: generateNonce()
        };
        const auditHash = hashAuditEvent(audit);

        const result = await relayerService.anchorAudit(wallet.address, auditHash);

        res.json({
            success: result.success,
            audit: { ...audit, actorAddress: wallet.address, auditHash },
            transaction: result
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * Get the anchored audit trail for an actor.
 * GET /actors/:actorId/audits
 */
app.get('/actors/:actorId/audits', async (req, res) => {
    try {
        const wallet = walletService.getWallet(req.params.actorId);
        if (!wallet) {
            return res.status(404).json({ error: 'Actor not found' });
        }

        const count = await activityService.getAuditCount(wallet.address);
        const audits = await activityService.getAuditEvents(wallet.address);

        res.json({ success: true, actorId: req.params.actorId, count, audits });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Consent endpoints (smoke-test surface for ConsentSystem; the production
// gate lives in the main backend — see docs/backend-integration-spec.md)

function requireConsentService(res) {
    if (!consentService) {
        res.status(503).json({ error: 'ConsentSystem not configured. Set CONSENT_CONTRACT_ADDRESS.' });
        return false;
    }
    return true;
}

/**
 * Grant consent on behalf of a user.
 * POST /consent
 * Body: { userId, recipient: address, purpose: name, scopes: [names], expiresAt?: unixSeconds }
 */
app.post('/consent', async (req, res) => {
    try {
        if (!requireConsentService(res)) return;
        const { userId, recipient, purpose, scopes, expiresAt } = req.body;

        if (!userId || !recipient || !purpose || !Array.isArray(scopes) || scopes.length === 0) {
            return res.status(400).json({ error: 'userId, recipient, purpose and non-empty scopes[] required' });
        }
        if (!ethers.isAddress(recipient)) {
            return res.status(400).json({ error: `recipient '${recipient}' is not a valid address` });
        }

        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found. Create user first.' });
        }

        // purposeCode/scopeMask throw on unknown names — validated at the boundary.
        const result = await consentService.grantConsent(
            wallet.address, recipient, purposeCode(purpose), scopeMask(scopes), expiresAt ?? 0
        );
        res.json(result);
    } catch (error) {
        const status = /Unknown (scope|purpose)/.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message });
    }
});

/**
 * Withdraw a user's consent.
 * POST /consent/withdraw
 * Body: { userId, consentId }
 */
app.post('/consent/withdraw', async (req, res) => {
    try {
        if (!requireConsentService(res)) return;
        const { userId, consentId } = req.body;

        if (!userId || !consentId) {
            return res.status(400).json({ error: 'userId and consentId required' });
        }
        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found' });
        }

        const result = await consentService.withdrawConsent(wallet.address, consentId);
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * The gate: is consent active for this user → recipient / purpose / scopes?
 * GET /consent/status?userId=&recipient=&purpose=&scopes=A,B
 */
app.get('/consent/status', async (req, res) => {
    try {
        if (!requireConsentService(res)) return;
        const { userId, recipient, purpose, scopes } = req.query;

        if (!userId || !recipient || !purpose || !scopes) {
            return res.status(400).json({ error: 'userId, recipient, purpose and scopes query params required' });
        }
        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found' });
        }

        const active = await consentService.isConsentActive(
            wallet.address, recipient, purposeCode(purpose), scopeMask(scopes.split(','))
        );
        res.json({ success: true, active });
    } catch (error) {
        const status = /Unknown (scope|purpose)/.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message });
    }
});

// Care Points endpoints (smoke-test surface for CarePointsLedger; production
// integration lives in the main backend — see docs/backend-integration-spec.md)

function requirePointsService(res) {
    if (!pointsService) {
        res.status(503).json({ error: 'CarePointsLedger not configured. Set CARE_POINTS_CONTRACT_ADDRESS.' });
        return false;
    }
    return true;
}

/**
 * Credit points (reward-engine path).
 * POST /points/earn
 * Body: { userId, amount, reason: earn-reason name }
 */
app.post('/points/earn', async (req, res) => {
    try {
        if (!requirePointsService(res)) return;
        const { userId, amount, reason } = req.body;

        if (!userId || !amount || !reason) {
            return res.status(400).json({ error: 'userId, amount and reason required' });
        }
        if (!Number.isInteger(amount) || amount <= 0) {
            return res.status(400).json({ error: 'amount must be a positive integer' });
        }

        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found. Create user first.' });
        }

        const result = await pointsService.earnPoints(wallet.address, amount, earnReasonCode(reason));
        res.json(result);
    } catch (error) {
        const status = /Unknown earn reason/.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message });
    }
});

/**
 * Redeem points (user-initiated, relayed).
 * POST /points/redeem
 * Body: { userId, amount, reason: redeem-reason name }
 */
app.post('/points/redeem', async (req, res) => {
    try {
        if (!requirePointsService(res)) return;
        const { userId, amount, reason } = req.body;

        if (!userId || !amount || !reason) {
            return res.status(400).json({ error: 'userId, amount and reason required' });
        }
        if (!Number.isInteger(amount) || amount <= 0) {
            return res.status(400).json({ error: 'amount must be a positive integer' });
        }

        const wallet = walletService.getWallet(userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found' });
        }

        const result = await pointsService.redeemPoints(wallet.address, amount, redeemReasonCode(reason));
        res.json(result);
    } catch (error) {
        const status = /Unknown redeem reason/.test(error.message) ? 400 : 500;
        res.status(status).json({ error: error.message });
    }
});

/**
 * The docs' reward ledger view: earned, redeemed, current balance.
 * GET /users/:userId/points
 */
app.get('/users/:userId/points', async (req, res) => {
    try {
        if (!requirePointsService(res)) return;
        const wallet = walletService.getWallet(req.params.userId);
        if (!wallet) {
            return res.status(404).json({ error: 'User not found' });
        }

        const ledger = await pointsService.getLedger(wallet.address);
        res.json({ success: true, userId: req.params.userId, ...ledger });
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
