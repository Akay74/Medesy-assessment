# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A hybrid on-chain/off-chain system for the Medesy healthcare protocol. The blockchain layer is a **tamper-resistant audit and settlement layer** — it stores only cryptographic proofs (hashes), attribution facts, and reward balances. All PII, health records, and reward-calculation logic stay off-chain. See `README.md` (smart-contract spec) and `Medesy_Trust_Architecture.md` (product/trust vision) for the full design rationale.

Four independent, immutable (non-upgradeable, no proxy) Solidity contracts:
- **`MedesyActivityTracker`** — anchors globally-unique activity hashes, a one-time identity hash per user, and relayer-only internal audit hashes (separate registry); `Pausable`, `AccessControl` (`RELAYER_ROLE`/`PAUSER_ROLE`/admin).
- **`ReferralSystem`** — records immutable user→referrer attribution and accrues ERC-20 reward balances that referrers self-claim; `Pausable` + reward-pool accounting.
- **`ConsentSystem`** — records consent grants (user → recipient provider, opaque purpose code + scope bitmask, optional expiry) and answers the `isConsentActive` gate the backend checks before releasing context; append-only records, withdraw + re-grant supported.
- **`CarePointsLedger`** — pure points ledger (no token) for user Care Points and provider growth incentives, distinguished by bytes32 reason codes; earn (`REWARD_ROLE`) / redeem (`RELAYER_ROLE` on-behalf, `VERIFIED_ROLE` self); append-only, no clawback.

A Node.js/Express **development test harness** (`src/`) drives the activity tracker via a relayer. It exists to exercise the contracts during development — it is **not** the production backend. Production integration (real relayer, wallet derivation, persistence, secrets management) lives in Medesy's main backend codebase; the contract-facing requirements for it are specified in `docs/backend-integration-spec.md`.

## Backend ↔ contract ABI

The backend targets the `MedesyActivityTracker` ABI (hash anchoring, **no points/ranks**). Shared ABI lives in `src/abi.js`; activity/identity hashes are built in `src/lib/hash.js`; read queries go through `src/services/ActivityService.js`.

**Attribution:** the relayer wallet holds `RELAYER_ROLE` and anchors via the on-behalf `anchorActivityFor`/`anchorIdentityFor` functions, passing the real user's address — so proofs are attributed on-chain to the **user**, not the relayer, while the relayer still pays gas. The public self-service entrypoints (`anchorActivity`, etc.) remain for users who submit their own transactions.

The target network is **Base** (Ethereum L2, OP Stack) everywhere: Base Mainnet (chain 8453) for production, **Base Sepolia** (chain 84532) for staging. `hardhat.config.js` defines both networks; `src/config.js` and `.env.example` default to Base Sepolia.

## Commands

Solidity (Hardhat, Solidity 0.8.20, optimizer runs=200):
```bash
npx hardhat compile              # compile contracts
npx hardhat test                 # run all unit tests (test/*.test.js, Mocha/Chai)
npx hardhat test test/ReferralSystem.test.js          # single test file
npx hardhat test --grep "claimRewards"                # single test by name
```
Note: `npm test` runs `node scripts/test-flow.js` — a live-network integration script, **not** the Hardhat unit tests. Use `npx hardhat test` for the unit suite.

Deployment (Base):
```bash
npm run deploy            # deploys both (activity then referral) to Base Mainnet
npm run deploy:activity   # ctor: (admin, relayer, pauser)
npm run deploy:referral   # ctor: (admin, rewarder, relayer, rewardToken)
npm run deploy:testnet    # same pair, to Base Sepolia (also *:testnet per contract)
```
Mainnet scripts map to `hardhat run scripts/deploy-*.js --network base`; the `:testnet` variants use `--network baseSepolia`. Constructor addresses come from env vars (`DEPLOY_ADMIN`, `DEPLOY_RELAYER`, `DEPLOY_PAUSER`, `DEPLOY_REWARDER`, `REWARD_TOKEN_ADDRESS`) validated by `scripts/lib/deploy-utils.js` — missing/malformed values fail fast before any network call; on Base Mainnet an EOA `DEPLOY_ADMIN` aborts (admin must be the Gnosis Safe); post-deploy role custody is verified on-chain automatically.

Backend:
```bash
npm start        # node src/index.js (Express API)
npm run dev      # nodemon (auto-reload)
```

Fuzzing & monitoring (optional):
```bash
echidna test/MedesyActivityTracker.t.sol --contract TestMedesyActivityTracker --config echidna.yaml   # property fuzzing
docker compose up                # Prometheus (:9090) + Grafana (:3000) stack
```

## Architecture

### Contract inheritance & shared files
```
errors.sol (GenericErrors interface — all custom errors live here)
  ├─ IMedesyActivityTracker.sol ──▶ MedesyActivityTracker.sol
  ├─ IReferralSystem.sol        ──▶ ReferralSystem.sol
  ├─ IConsentSystem.sol         ──▶ ConsentSystem.sol
  └─ ICarePointsLedger.sol      ──▶ CarePointsLedger.sol
structs.sol (SharedStructs library — IdentityAnchor + ConsentRecord)
```
- All custom errors are centralized in `contracts/errors.sol` (`GenericErrors`), which both interfaces inherit. Add new errors there, not inline in contracts. The set is pruned to errors actually used.
- Each contract implements an interface (`I*.sol`) following an interface-driven pattern. Events and NatSpec live on the interface. Both contracts override `supportsInterface` (ERC-165 via AccessControl).
- `MAX_BATCH_SIZE_LIMIT = 30` is a hard cap in both contracts; admin can lower the live `_maxBatchSize` via `setMaxBatchSize` but never above 30. Batch functions revert with `EmptyBatch`, `BatchLimitExceeded`, and (where paired) `NoArrayParity`. All batches are **fail-fast** — any invalid item reverts the whole batch (no partial application, no silent skips).

### MedesyActivityTracker
- Anchoring exists in two forms: caller-attributed (`anchorActivity`/`anchorActivityBatch`/`anchorIdentity`, `msg.sender`, gated by `VERIFIED_ROLE` — an allowlist that stops anonymous callers front-running the globally-unique hashes) and relayer on-behalf (`anchorActivityFor`/`anchorActivityBatchFor`/`anchorIdentityFor`, gated by `RELAYER_ROLE`, attributes to the passed `user`).
- Activity hashes are **globally unique** — a repeat hash reverts `DuplicateActivityAnchor`. Identity can be anchored exactly once per address (`IdentityAlreadySet`).
- **No on-chain activity list**: only a per-user `getActivityCount` + `isActivityAnchored(hash)`. Full history is read from `ActivityAnchored` event logs (the `ActivityService.getActivities` does this). This is a deliberate gas optimization.
- **Audit anchoring** (`anchorAuditFor`/`anchorAuditBatchFor`, relayer-only by design — no VERIFIED self-service): tamper-evident proofs of internal operational actions (care-plan edits, referral edits, consent-withdrawal reasons). Separate registry + per-actor count (`isAuditAnchored`/`getAuditCount`) so audit anchors never inflate user activity history; history from `AuditAnchored` events. Hash preimage convention is `hashAuditEvent` in `src/lib/hash.js` — `previousStateHash`/`newStateHash` chain each edit to the record state before/after.
- Roles: admin (`setMaxBatchSize`), `RELAYER_ROLE` (on-behalf anchoring), `VERIFIED_ROLE` (self-service anchoring; not granted at construction — admin grants it), `PAUSER_ROLE` (`pause`/`unpause`; anchoring is `whenNotPaused`). No `ReentrancyGuard` — there are no external calls.

### ReferralSystem
- Roles: `DEFAULT_ADMIN_ROLE`/`ADMIN_ROLE` (roles, batch registration, batch size, also granted `PAUSER_ROLE`), `REWARD_ROLE` (allocation), `RELAYER_ROLE` (on-behalf registration), `VERIFIED_ROLE` (self-service registration; admin-granted), `PAUSER_ROLE`. Constructor is `(admin, rewarder, relayer, rewardToken)`.
- Registration writes-once `_userToReferrer` (`AlreadyReferralSet`, `SelfReferral`) and tracks `getReferralCount`/`isRegistered`, via three paths: `registerReferral(referrer)` (self-only, `VERIFIED_ROLE`, attributes to `msg.sender`), `registerReferralFor(user, referrer)` (`RELAYER_ROLE`, on-behalf), and `batchRegisterReferral` (admin).
- `allocateReward` / `batchAllocateRewards` (REWARD_ROLE) accrue balances and emit `RewardsAllocated(referrer, amount, newTotal)`; batch reverts on any zero amount (fail-fast). Allocations are solvency-capped: `_totalAllocated` (the outstanding liability, exposed via `getTotalAllocated`) can never exceed the funded pool, else `InsufficientRewardPool` — so every accrued reward is claimable. `claimRewards` pulls the caller's balance via `SafeERC20.safeTransfer` (CEI + `nonReentrant`) and is deliberately **not** `whenNotPaused` (pausing halts accrual/registration but never traps earned rewards). `depositRewardPool` funds the pool, crediting/emitting the actually-received amount (fee-on-transfer safe; `getRewardPoolBalance`).
- Reward token is **immutable** (set at construction; no setter). Uses `Pausable` + `ReentrancyGuard` + `SafeERC20`.

### Dev-harness services (`src/`) — not production code
- `WalletService` — deterministically derives a wallet per off-chain `userId` from `sha256(userId + WALLET_SECRET)`. In-memory `Map` only (not persisted). **Demo-grade by design — not a pattern to copy**; the production derivation scheme (HKDF + per-user salt + persistence) is specified in `docs/backend-integration-spec.md`.
- `RelayerService` — single relayer wallet (`RELAYER_PRIVATE_KEY`, must hold `RELAYER_ROLE`) anchors on users' behalf via the `*For` functions.
- `ActivityService` — read-only queries; `getActivities` reads `ActivityAnchored` event logs.
- `src/index.js` — Express API: `POST /users`, `POST /activity`, `POST /identity`, `GET /users/:userId/activities`. `src/config.js` holds network/contract config; `POINTS` is off-chain metadata folded into the activity hash.

### ConsentSystem
- The trust-layer gate: backend checks `isConsentActive(user, recipient, purpose, dataScopes)` before releasing context to a participant. `purpose` (bytes32) and `dataScopes` (bitmask) are opaque on-chain; the canonical registry lives in `src/lib/consent.js` (extend by appending — never renumber a flag).
- **Unlike identity/referral, consent is re-grantable**: withdraw stamps `withdrawnAt` (append-only, nothing deleted), and a new grant for the same (user, recipient, purpose) succeeds once the old one is withdrawn/expired — but reverts `ConsentAlreadyActive` while it's active (explicit withdraw-then-grant, unambiguous audit trail). At most one active consent per triple.
- Optional `expiresAt` (0 = until withdrawn); expired consents turn inactive with no transaction and cannot be withdrawn (`ConsentNotActive`), only re-granted over.
- Withdrawal is role-free for the owner and **pause-exempt** (same principle as `claimRewards`: pause freezes what the platform does, never what the user controls). Granting is `VERIFIED_ROLE` (self) / `RELAYER_ROLE` (`*For` on-behalf), `whenNotPaused`.
- No batch operations by design — consent is one user decision at a time.

### CarePointsLedger
- Pure points ledger — the docs' "Reward Ledger" (earned/redeemed/balance/history): no token, no withdrawal; redemption spends points on services. Referral **token commissions** stay in `ReferralSystem`; this is a separate deployment with its own pause domain.
- One ledger for users (adherence, follow-ups, screenings) and providers (referrals, onboarding, coordination) — segmented by indexed bytes32 `reason` codes; canonical registry in `src/lib/points.js` (append-only, never repurpose).
- **Append-only, no clawback**: the only debit path is user-authorized redemption; no admin balance adjustment exists. Per-account invariant `balance == totalEarned - totalRedeemed` (fuzz-verified). Overdraw reverts `InsufficientPoints`.
- **Redemption is `whenNotPaused` — deliberate deviation from `claimRewards`' pause exemption**: with no clawback, pause is the only containment for a compromised REWARD_ROLE key, so it must freeze spending of fraudulent points too. Don't "fix" this to match the referral pattern.

### Test mocks
- `contracts/token/MockERC20.sol` — mintable ERC-20 for ReferralSystem tests.
- `contracts/mocks/ReentrantCallerMock.sol` — reentrancy harness for the tracker.
- `test/MedesyActivityTracker.t.sol`, `test/ConsentSystem.t.sol`, `test/CarePointsLedger.t.sol` — Echidna property-test contracts (not Hardhat/Foundry unit tests).

## Conventions

- Solidity `^0.8.20`. MIT license.
- Revert with the shared custom errors from `GenericErrors`; do not introduce `require` string messages.
- Keep on-chain data minimal — hashes/attribution/balances only. Never add PII, health data, or off-chain business logic to a contract (this is the core design constraint, see `Medesy_Trust_Architecture.md`).
- On-chain anchors are **append-only and permanent by design** — identity anchors and referral attribution have no correction/reset/admin-override path (an editable "immutable" record would defeat the tamper-resistance guarantee). Mistaken anchors are remediated off-chain (the off-chain layer is the source of truth; e.g., re-issue the user a fresh address). Do not add such overrides.
- **No production secrets in this repo — ever.** `.env` holds dev/testnet values only: `DEPLOYER_PRIVATE_KEY` (signs deployments, holds no on-chain role afterwards), `RELAYER_PRIVATE_KEY` + `WALLET_SECRET` (dev harness only), `ETHERSCAN_API_KEY`. Production secrets live in the main backend codebase behind its secrets manager. Deployments sign with `DEPLOYER_PRIVATE_KEY`; the relayer/admin/pauser/rewarder identities are constructor *addresses*.
- On-chain admin custody: `DEFAULT_ADMIN_ROLE` on any non-testnet deployment must be a Gnosis Safe, never an EOA — see `docs/admin-custody-and-incident-response.md`.
