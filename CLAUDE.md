# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A hybrid on-chain/off-chain system for the Medesy healthcare protocol. The blockchain layer is a **tamper-resistant audit and settlement layer** — it stores only cryptographic proofs (hashes), attribution facts, and reward balances. All PII, health records, and reward-calculation logic stay off-chain. See `README.md` (smart-contract spec) and `Medesy_Trust_Architecture.md` (product/trust vision) for the full design rationale.

Two independent, immutable (non-upgradeable, no proxy) Solidity contracts:
- **`MedesyActivityTracker`** — anchors activity hashes and a one-time identity hash per user wallet.
- **`ReferralSystem`** — records immutable user→referrer attribution and accrues ERC-20 reward balances that referrers self-claim.

A Node.js/Express backend (`src/`) is also present but see the **critical caveat** below before touching it.

## Backend ↔ contract ABI (reconciled)

The Node.js backend (`src/`) now targets the current `MedesyActivityTracker` ABI — hash anchoring, **no points/ranks**. Shared ABI lives in `src/abi.js`; activity/identity hashes are built in `src/lib/hash.js`. Read queries go through `src/services/ActivityService.js` (replaced the old `RankService`).

**Attribution caveat (deliberate):** the contract's `anchorActivity`/`anchorIdentity` record for `msg.sender`, and the backend submits everything through one relayer wallet — so all anchors are attributed on-chain to the **relayer address, not the individual user**. This was the chosen tradeoff (keeps it gasless/simple). To restore per-user attribution, add a role-gated `anchorActivityFor(address user, bytes32 hash)` to the contract and have `RelayerService` call that instead. The caveat is documented in `RelayerService` and `abi.js`.

Similarly, the network differs by layer: `README.md` describes **Base** (Ethereum L2) as the target; `hardhat.config.js`, `src/config.js`, and `.env.example` are all configured for **Polygon Amoy** testnet. Confirm the intended network before deploying.

## Commands

Solidity (Hardhat, Solidity 0.8.20, optimizer runs=200):
```bash
npx hardhat compile              # compile contracts
npx hardhat test                 # run all unit tests (test/*.test.js, Mocha/Chai)
npx hardhat test test/ReferralSystem.test.js          # single test file
npx hardhat test --grep "claimRewards"                # single test by name
```
Note: `npm test` runs `node scripts/test-flow.js` — a live-network integration script (uses the stale ABI), **not** the Hardhat unit tests. Use `npx hardhat test` for the unit suite.

Deployment (Polygon Amoy as configured):
```bash
npx hardhat run scripts/deploy-activity.js --network polygonAmoy
npx hardhat run scripts/deploy-referral.js --network polygonAmoy
```
Both deploy scripts have hardcoded `0x...` placeholder addresses (`initialAdmin`, `rewardTokenAddress`) that must be edited before running. The `npm run deploy` script points at a non-existent `scripts/deploy.js` and is broken — use the explicit scripts above.

Backend:
```bash
npm start        # node src/index.js (Express API)
npm run dev      # nodemon (auto-reload)
```

Fuzzing & monitoring (optional):
```bash
echidna .                        # Echidna property fuzzing; config in echidna.yaml, props in test/*.t.sol
docker compose up                # Prometheus (:9090) + Grafana (:3000) stack
```

## Architecture

### Contract inheritance & shared files
```
errors.sol (GenericErrors interface — all custom errors live here)
  ├─ IMedesyActivityTracker.sol ──▶ MedesyActivityTracker.sol
  └─ IReferralSystem.sol        ──▶ ReferralSystem.sol
structs.sol (SharedStructs library — Activity, IdentityAnchor)
```
- All custom errors are centralized in `contracts/errors.sol` (`GenericErrors`), which both interfaces inherit. Add new errors there, not inline in contracts.
- Shared structs go in `contracts/structs.sol` (`SharedStructs` library).
- Each contract implements an interface (`I*.sol`) following a "Polytrade" interface-driven pattern. Events and NatSpec live on the interface.
- `MAX_BATCH_SIZE_LIMIT = 30` is a hard cap in both contracts; admin can lower the live `_maxBatchSize` via `setMaxBatchSize` but never above 30. Batch functions check array parity (`NoArrayParity`) and non-empty input.

### MedesyActivityTracker
- Users call `anchorActivity`/`anchorActivityBatch`/`anchorIdentity` for `msg.sender` (no relayer-on-behalf-of in the current contract). Identity can be anchored exactly once (`IdentityAlreadySet`).
- Activities are append-only per user; read back via `getActivityCount` + paginated `getActivities(user, start, end)`.
- `DEFAULT_ADMIN_ROLE` (== `ADMIN_ROLE`) set at construction; only role-gated function is `setMaxBatchSize`. Uses `ReentrancyGuard`.

### ReferralSystem
- Roles: `DEFAULT_ADMIN_ROLE`/`ADMIN_ROLE` (manages roles + batch size), `REGISTRAR_ROLE` (granted to admin at construction), `REWARD_ROLE` (allocates rewards; assigned separately).
- `registerReferral`/`batchRegisterReferral`: write-once `_userToReferrer` mapping (reverts `AlreadyReferralSet`, `SelfReferral`).
- `batchAddRewards` (REWARD_ROLE only) accrues balances; zero amounts are skipped silently. `claimRewards` pulls the caller's balance via `SafeERC20.safeTransfer` (checks-effects-interactions: balance zeroed before transfer). The contract must be pre-funded with reward tokens.
- Uses `ReentrancyGuard` + `SafeERC20`.

### Backend services (`src/`, stale ABI — see caveat above)
- `WalletService` — deterministically derives a wallet per off-chain `userId` from `sha256(userId + WALLET_SECRET)`. In-memory `Map` only (not persisted).
- `RelayerService` — single relayer wallet (`RELAYER_PRIVATE_KEY`) submits gasless txs on users' behalf.
- `RankService` — read-only on-chain queries.
- `src/index.js` — Express API: `POST /users`, `POST /activity`, `GET /users/:userId/rank`. `src/config.js` holds network/contract config and the `POINTS` map.

### Test mocks
- `contracts/token/MockERC20.sol` — mintable ERC-20 for ReferralSystem tests.
- `contracts/mocks/ReentrantCallerMock.sol` — reentrancy attack harness for the tracker.
- `test/MedesyActivityTracker.t.sol` — Echidna property-test contract (not a Hardhat/Foundry unit test).

## Conventions

- Solidity `^0.8.20` (one file, `structs.sol`, uses `^0.8.17`). MIT license.
- Revert with the shared custom errors from `GenericErrors`; do not introduce `require` string messages.
- Keep on-chain data minimal — hashes/attribution/balances only. Never add PII, health data, or off-chain business logic to a contract (this is the core design constraint, see `Medesy_Trust_Architecture.md`).
- `.env` holds secrets (`RELAYER_PRIVATE_KEY`, `WALLET_SECRET`, API keys); `.env.example` documents the keys.
