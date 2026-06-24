require('dotenv').config();

const config = require('../src/config');
const WalletService = require('../src/services/WalletService');
const RelayerService = require('../src/services/RelayerService');
const ActivityService = require('../src/services/ActivityService');
const { hashActivity } = require('../src/lib/hash');
const { ACTIVITY_TRACKER_ABI } = require('../src/abi');

async function testFlow() {
    console.log("Starting End-to-End Test Flow\n");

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

    // Test 1: Create users
    console.log("Test 1: Creating test users...");
    const users = [
        { userId: 'alice', name: 'Alice' },
        { userId: 'bob', name: 'Bob' },
        { userId: 'charlie', name: 'Charlie' }
    ];

    const wallets = users.map(user => {
        const wallet = walletService.generateWallet(user.userId);
        console.log(`Created wallet for ${user.name}: ${wallet.address}`);
        return { ...user, wallet };
    });

    console.log("");

    // Test 2: Anchor activities on behalf of each user (attributed to the user)
    console.log("Test 2: Anchoring activities...");

    const activities = [
        { user: wallets[0], activityType: 'LOGIN' },
        { user: wallets[0], activityType: 'APPOINTMENT_CREATED' },
        { user: wallets[0], activityType: 'APPOINTMENT_FULFILLED' },
        { user: wallets[1], activityType: 'LOGIN' },
        { user: wallets[1], activityType: 'ARTICLES_READ' },
        { user: wallets[2], activityType: 'PRESCRIPTION_COLLECTED' }
    ];

    for (const a of activities) {
        const record = {
            userId: a.user.userId,
            activityType: a.activityType,
            points: config.POINTS[a.activityType] ?? 10,
            timestamp: Date.now(),
            nonce: Math.floor(Math.random() * 1e9)
        };
        const result = await relayerService.anchorActivity(a.user.wallet.address, hashActivity(record));

        if (result.success) {
            console.log(`${a.user.name} - ${a.activityType} -> ${result.activityHash}`);
        } else {
            console.log(`Failed: ${result.error}`);
        }

        // Small delay to avoid nonce issues
        await new Promise(resolve => setTimeout(resolve, 2000));
    }

    console.log("");

    // Test 3: Read back anchored activities per user (from event logs)
    console.log("Test 3: Reading anchored activities...");
    for (const u of wallets) {
        const count = await activityService.getActivityCount(u.wallet.address);
        const list = await activityService.getActivities(u.wallet.address);
        console.log(`${u.name} (${u.wallet.address}): ${count} activities`);
        list.forEach((act, i) => console.log(`  [${i}] ${act.date} -> ${act.activityHash}`));
    }

    // Test 4: Gas estimation
    console.log("");
    console.log("Test 4: Gas Cost Analysis");
    const sampleHash = hashActivity({ userId: 'sample', activityType: 'LOGIN', points: 5, timestamp: Date.now(), nonce: 1 });
    const gasEstimate = await relayerService.estimateGas(wallets[0].wallet.address, sampleHash);
    console.log(`Single anchorActivityFor gas estimate: ${gasEstimate}`);

    const relayerBalance = await relayerService.getBalance();
    console.log(`Relayer remaining balance: ${relayerBalance}`);
}

// Run test
testFlow()
    .then(() => {
        console.log("Test flow completed!");
        process.exit(0);
    })
    .catch((error) => {
        console.error("Test failed:", error);
        process.exit(1);
    });
