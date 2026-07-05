# Medesy Protocol — Technical Documentation
### Smart Contract Suite v2.0

> **Author:** Medesy Engineering
> **Solidity Version:** `^0.8.20`
> **License:** MIT
> **Network:** Base (Ethereum Layer 2, EVM-compatible) — Base Mainnet `8453` production, Base Sepolia `84532` staging
> **Deployment Model:** Standard immutable contracts — no proxy, no upgradeability

> **Repository scope:** this repo contains the smart contracts, deployment tooling, and a development test harness (`src/`). The harness exists to exercise the contracts — production backend integration lives in Medesy's main backend codebase, built against `docs/backend-integration-spec.md`. **No production secret is ever stored in or required by this repo**; deployments sign with a dedicated `DEPLOYER_PRIVATE_KEY` that holds no on-chain role after deploy.

---

## Table of Contents

1. [Why Blockchain? The Core Justification](#1-why-blockchain-the-core-justification)
2. [Network Selection: Base (Ethereum L2)](#2-network-selection-base-ethereum-l2)
3. [System Architecture](#3-system-architecture)
4. [Contract Suite Breakdown](#4-contract-suite-breakdown)
   - 4.1 [Shared Error Library — `errors.sol`](#41-shared-error-library--errorssol)
   - 4.2 [Shared Structs — `structs.sol`](#42-shared-structs--structssol)
   - 4.3 [Activity Tracker — `MedesyActivityTracker.sol`](#43-activity-tracker--medesyactivitytrackersol)
   - 4.4 [Referral System — `ReferralSystem.sol`](#44-referral-system--referralsystemsol)
   - 4.5 [Consent System — `ConsentSystem.sol`](#45-consent-system--consentsystemsol)
   - 4.6 [Care Points Ledger — `CarePointsLedger.sol`](#46-care-points-ledger--carepointsledgersol)
5. [Access Control & Roles](#5-access-control--roles)
6. [Event Log](#6-event-log)
7. [Security Design](#7-security-design)
8. [Data Flow Diagrams](#8-data-flow-diagrams)
9. [Deployment Reference](#9-deployment-reference)
10. [Key Design Decisions & Trade-offs](#10-key-design-decisions--trade-offs)

---

## 1. Why Blockchain? The Core Justification

### The Problem: Trust Across Independent Parties

Medesy operates at the intersection of multiple independent actors — patients, healthcare providers, partner clinics, referrers, and incentive sponsors. In this environment, a traditional centralised database creates an inherent and structural trust problem: **whoever controls the database controls the truth.**

In practice this means:

- A partner clinic cannot independently verify that a referred patient's activity was correctly recorded without trusting Medesy's internal systems.
- A referrer cannot prove their reward entitlement was calculated honestly without access to internal business logic they have no visibility into.
- A patient cannot verify that their healthcare activity was permanently recorded or that it has not been retroactively altered.
- External auditors and regulators face an all-or-nothing reliance on Medesy's own reporting, with no independent verification path.

This is not a hypothetical risk — it is the foundational limitation of any system where a single actor controls the record of incentive and verification events. No legal contract or SLA eliminates the technical ability of a database operator to edit, backdate, or delete records.

### The Blockchain Solution: Shared, Tamper-Resistant State

Blockchain removes the single point of authority. Once a transaction is confirmed, its content becomes part of an append-only, cryptographically linked chain of blocks validated by a decentralised network of nodes. **No single party — including Medesy — can alter a confirmed record.**

The Medesy protocol uses two smart contracts to instantiate this guarantee across its two most trust-sensitive domains:

**Domain 1 — Healthcare Activity Verification (`MedesyActivityTracker`)**

Every validated healthcare activity is anchored on-chain as a Keccak-256 hash — a cryptographic fingerprint of the backend record. This hash is permanently and publicly associated with the patient's wallet address. The specific guarantee delivered is:

- **Non-repudiation:** Once anchored, neither Medesy nor any partner can deny that a specific activity occurred. The hash is immutable proof.
- **Duplicate prevention:** The `_activityAnchors` mapping enforces **global** hash uniqueness. The same activity fingerprint cannot be anchored twice — by any user — so a single proof can never be replayed or reused to inflate off-chain reward triggers.
- **Correct attribution:** The backend relayer anchors via on-behalf functions (`anchorActivityFor` etc.) that attribute each proof to the **user's** address, not the relayer's — so the relayer pays gas while the on-chain record still belongs to the patient.
- **Independent auditability:** Any third party can query `isActivityAnchored(hash)` or read the `ActivityAnchored` event log to verify activity history, without depending on Medesy's internal systems.

**Domain 2 — Referral Attribution & Reward Distribution (`ReferralSystem`)**

Referral relationships and reward allocations are recorded on-chain with the following guarantees:

- **Immutable attribution:** The `_userToReferrer` mapping is written exactly once per user and can never be overwritten — not even by an admin. A referrer's claim to their referred users cannot be disputed or reassigned after the fact.
- **Transparent reward accounting:** Every reward allocation emits a `RewardsAllocated` event with the amount credited and the running total. Any referrer can independently verify their balance history from public chain data without trusting Medesy's reporting.
- **Solvency-backed rewards:** Allocations are capped so the total outstanding liability (`getTotalAllocated()`) can never exceed the funded pool (`getRewardPoolBalance()`). Every accrued reward is claimable by construction.
- **Self-custody claiming:** Referrers withdraw their rewards directly from the smart contract via `claimRewards()` — deliberately available **even while the contract is paused**, so earned rewards can never be trapped. Medesy has no technical ability to withhold, redirect, or intercept funds that have been allocated on-chain.
- **Auditability for partners:** Partner organisations can verify the reward pool, confirm individual referrer balances, and trace every allocation event — all without API access to internal systems.

### What Stays Off-Chain (and Why)

The system deliberately uses a **hybrid architecture**. Detailed patient health records, personal identifiable information, and reward calculation logic remain off-chain. The blockchain stores only cryptographic proofs and attribution facts — the minimum data set needed to make incentive outcomes independently verifiable. This is a deliberate design decision that balances privacy (GDPR/HIPAA considerations), gas cost, and blockchain's core value proposition.

```
Off-chain (Backend Database)           On-chain (Base Blockchain)
─────────────────────────────          ──────────────────────────────────
Patient health records                 Activity hash fingerprints
Reward calculation engine              One-time identity commitment hashes
User PII and userId↔wallet mapping     User → Referrer mappings (immutable)
Business rules & eligibility           Reward balances per referrer
Activity type, points, scoring         Role-gated write access log
                                       Full event history (tamper-proof)
```

> **Note:** points, scores, and ranks are **off-chain metadata**. They are folded into the hashed activity payload (so they are covered by the fingerprint) but are never stored or computed on-chain. Similarly, the userId↔wallet mapping lives off-chain in the backend's `WalletService`; on-chain identity is a one-time `bytes32` commitment hash per address (`anchorIdentity`).

The blockchain acts as a **tamper-resistant audit layer and settlement engine**, not a general-purpose database. This is the correct use of the technology.

---

## 2. Network Selection: Base (Ethereum L2)

### Protocol: Public Blockchain — Ethereum Layer 2

Medesy deploys on **Base**, a Layer 2 blockchain built on the Optimism OP Stack, fully EVM-compatible, and anchored to Ethereum mainnet for security. **Base Mainnet (chain ID `8453`)** is the production network; **Base Sepolia (chain ID `84532`)** is the staging/testnet.

### Why a Public Blockchain (vs. Private/Permissioned)

A private or consortium blockchain would defeat the core purpose. If Medesy or a partner consortium controls the validator set, the tamper-resistance guarantee disappears — the validators can collude to rewrite history. The audit value only holds on a sufficiently decentralised public network where no single party controls consensus.

Public deployment also means:
- Any third party can independently verify records using free public tools (Basescan block explorer, ethers.js, etc.)
- Audit firms and regulators do not need special API access
- Smart contract bytecode is publicly verifiable against the source code

### Why Ethereum Layer 2 (vs. Ethereum Mainnet)

Ethereum mainnet provides maximum decentralisation and security but is cost-prohibitive for a healthcare application with frequent, small-value anchoring events. A single `anchorActivity` call on mainnet during a busy period could cost several dollars in gas fees — making patient-facing interactions uneconomical.

Base solves this with the **Optimistic Rollup** architecture:

| Property | Ethereum Mainnet | Base (L2) |
|---|---|---|
| Avg. transaction fee | $2–$20+ (variable) | $0.001–$0.01 (typical) |
| Finality (soft) | ~15 seconds | ~2 seconds |
| Finality (hard) | ~12 minutes | ~7 days (challenge window) |
| Security root | Ethereum PoS | Ethereum PoS (via settlement) |
| EVM compatibility | Full | Full (OP Stack) |
| Block explorer | Etherscan | Basescan |
| Developer tooling | Full ecosystem | Full (identical to mainnet) |

### Why Base Specifically (vs. Other L2s)

Base is operated by Coinbase, providing institutional-grade infrastructure reliability. It has the same bytecode compatibility as Ethereum mainnet, meaning the contracts compiled and tested for one environment deploy identically on the other. Crucially, Base inherits Ethereum's security through its fraud proof mechanism — transactions are ultimately settled on Ethereum mainnet, giving the record the same long-term tamper-resistance as Ethereum itself.

### Practical Cost Illustration

The `anchorActivityBatchFor` function can process up to 30 activities in a single transaction. On Base at typical gas prices:

```
Single anchorActivityFor:       ~$0.001–$0.005 per call
anchorActivityBatchFor (30):    ~$0.005–$0.02 per batch
                                = effectively < $0.001 per activity
```

This makes frequent healthcare activity tracking economically viable at scale.

### Network Reference

| Parameter | Base Mainnet | Base Sepolia |
|---|---|---|
| Chain ID | `8453` | `84532` |
| RPC URL | `https://mainnet.base.org` | `https://sepolia.base.org` |
| Explorer | `https://basescan.org` | `https://sepolia.basescan.org` |
| Hardhat network name | `base` | `baseSepolia` |
| Deploy commands | `npm run deploy` | `npm run deploy:testnet` |

Contract verification uses the unified **Etherscan V2** API (`ETHERSCAN_API_KEY` in `.env`); both Base networks are built into `hardhat-verify` — no custom chain config required.

---

## 3. System Architecture

### High-Level Overview

```
┌───────────────────────────────────────────────────────────────────────┐
│                          MEDESY BACKEND                                │
│  ┌──────────────────┐   ┌──────────────────┐   ┌───────────────────┐  │
│  │  Activity Engine │   │  Reward Engine   │   │  WalletService    │  │
│  │  (validates &    │   │  (calculates     │   │  (off-chain       │  │
│  │   hashes acts.)  │   │   referral rwds) │   │   userId→wallet)  │  │
│  └────────┬─────────┘   └────────┬─────────┘   └───────────────────┘  │
└───────────│──────────────────────│────────────────────────────────────┘
            │ RELAYER_ROLE         │ REWARD_ROLE / RELAYER_ROLE
            ▼                      ▼
┌────────────────────────────┐  ┌──────────────────────────────┐
│   MedesyActivityTracker    │  │       ReferralSystem         │
│  ────────────────────────  │  │  ──────────────────────────  │
│  • anchorActivity[Batch]   │  │  • registerReferral          │
│  • anchorIdentity          │  │  • registerReferralFor       │
│  • anchorActivity[Batch]For│  │  • batchRegisterReferral     │
│  • anchorIdentityFor       │  │  • allocateReward / batch…   │
│  • pause() / unpause()     │  │  • claimRewards()            │
│  • setMaxBatchSize()       │  │  • depositRewardPool()       │
│                            │  │  • pause() / unpause()       │
│                            │  │  • setMaxBatchSize()         │
└──────────┬─────────────────┘  └──────────────┬───────────────┘
           │                                   │
           │           Shared Library          │
           └──────────────┬────────────────────┘
                          │
                  ┌───────▼────────┐
                  │   errors.sol   │
                  │  GenericErrors │
                  └───────┬────────┘
                          │ inherited by
                  ┌───────┴────────┐
                  │  Interfaces    │
                  │  IMedesy...    │
                  │  IReferral...  │
                  └────────────────┘
```

Each anchoring/registration action exists in two forms:
- **Caller-attributed** (`anchorActivity`, `anchorIdentity`, `registerReferral`) — the record attributes to `msg.sender`; gated by `VERIFIED_ROLE`, an admin-granted allowlist that stops anonymous callers front-running the globally-unique hashes.
- **Relayer on-behalf** (`anchorActivityFor`, `anchorIdentityFor`, `registerReferralFor`) — gated by `RELAYER_ROLE`; the backend relayer pays gas but the record attributes to the passed `user` address.

### File Dependency Graph

```
errors.sol (GenericErrors interface)     structs.sol (SharedStructs library)
    ├── IMedesyActivityTracker.sol  ◄────────┤ (IdentityAnchor)
    │       └── MedesyActivityTracker.sol    │
    │               ├── AccessControl (OZ)   │
    │               └── Pausable (OZ)        │
    │                                        │
    ├── IReferralSystem.sol                  │
    │       └── ReferralSystem.sol           │
    │               ├── AccessControl (OZ)   │
    │               ├── Pausable (OZ)        │
    │               ├── ReentrancyGuard (OZ) │
    │               └── SafeERC20 (OZ)       │
    │                                        │
    ├── IConsentSystem.sol  ◄────────────────┘ (ConsentRecord)
    │       └── ConsentSystem.sol
    │               ├── AccessControl (OZ)
    │               └── Pausable (OZ)
    │
    └── ICarePointsLedger.sol
            └── CarePointsLedger.sol
                    ├── AccessControl (OZ)
                    └── Pausable (OZ)
```

### Deployment Architecture

Both contracts are **standard immutable deployments** — no proxy pattern, no upgrade mechanism. Each contract is:
- Deployed once with a `constructor`
- Verified on Basescan by uploading source code
- Immutable thereafter: bytecode cannot change post-deployment
- Independently addressable and auditable

---

## 4. Contract Suite Breakdown

### 4.1 Shared Error Library — `errors.sol`

**Type:** Solidity `interface` (`GenericErrors`)
**Purpose:** Single source of truth for all protocol custom errors. Both contract interfaces inherit it, so any implementing contract automatically surfaces these errors in its ABI. Only errors actually used by the suite are declared.

**Shared errors:**

| Error | Category | Trigger Condition |
|---|---|---|
| `InvalidAddress()` | Input validation | Zero or forbidden address supplied |
| `InvalidInput()` | Input validation | Scalar input is zero or out of range |
| `EmptyBatch()` | Batch safety | Batch array contains zero elements |
| `NoArrayParity()` | Batch safety | Parallel batch arrays have different lengths |
| `BatchLimitExceeded()` | Batch safety | Batch exceeds the current max batch size |

**Activity Tracker errors:**

| Error | Trigger |
|---|---|
| `InvalidActivityHash()` | Activity hash is `bytes32(0)` |
| `DuplicateActivityAnchor()` | Hash already anchored (global uniqueness) |
| `IdentityAlreadySet()` | Address already has an identity anchor |
| `InvalidAuditHash()` | Audit hash is `bytes32(0)` |
| `DuplicateAuditAnchor()` | Audit hash already anchored (separate global registry) |

**Referral System errors:**

| Error | Trigger |
|---|---|
| `SelfReferral()` | `user == referrer` |
| `AlreadyReferralSet()` | User already has a referrer |
| `NoRewardsToClaim()` | Caller's reward balance is zero |
| `InsufficientRewardPool()` | Allocation would exceed the funded pool |

**Consent System errors:**

| Error | Trigger |
|---|---|
| `SelfConsent()` | `user == recipient` |
| `ConsentAlreadyActive()` | An active consent exists for the same (user, recipient, purpose) — withdraw first |
| `ConsentNotFound()` | Consent id does not exist |
| `ConsentNotActive()` | Acting on a withdrawn or expired consent |
| `NotConsentOwner()` | Withdrawal attempted by someone other than the granting user |

**Care Points Ledger errors:**

| Error | Trigger |
|---|---|
| `InsufficientPoints()` | Redemption exceeds the account's points balance |

Custom errors (Solidity 0.8.4+) are used throughout instead of `require` strings — cheaper to deploy and revert with, and they encode richer type information for off-chain tooling.

---

### 4.2 Shared Structs — `structs.sol`

**Type:** Solidity `library` (`SharedStructs`)

```solidity
struct IdentityAnchor {
    bytes32 identityHash; // Hash of identity document or commitment
    uint256 timestamp;    // Block timestamp when anchored
    bool isSet;           // Whether identity is already set
}

struct ConsentRecord {
    address user;        // Who granted the consent (owns the record)
    uint64 grantedAt;    // Block timestamp of the grant
    address recipient;   // Provider wallet the consent is granted to
    uint64 expiresAt;    // Expiry timestamp; 0 = active until withdrawn
    uint64 withdrawnAt;  // Withdrawal timestamp; 0 = not withdrawn
    bytes32 purpose;     // Opaque purpose code (defined off-chain)
    uint256 dataScopes;  // Bitmask of data-scope flags (defined off-chain). Never PII.
}
```

Activity history is deliberately **not** stored on-chain — it is reconstructed from `ActivityAnchored` event logs (see §4.3). Consent records are persisted (the `isConsentActive` gate must be answerable on-chain) but append-only: withdrawal stamps `withdrawnAt`, nothing is ever deleted or edited.

---

### 4.3 Activity Tracker — `MedesyActivityTracker.sol`

**Implements:** `IMedesyActivityTracker`
**Inherits:** `AccessControl`, `Pausable`
**Deployment:** Standard constructor, no proxy

#### Constants

| Name | Value | Purpose |
|---|---|---|
| `MAX_BATCH_SIZE_LIMIT` | `30` | Hard cap on batch size — admin can lower the live limit, never raise above this |
| `ADMIN_ROLE` | `DEFAULT_ADMIN_ROLE` | System parameter updates, role grants |
| `RELAYER_ROLE` | `keccak256("RELAYER_ROLE")` | Backend on-behalf anchoring key |
| `VERIFIED_ROLE` | `keccak256("VERIFIED_ROLE")` | Allowlist for self-service (caller-attributed) anchoring |
| `PAUSER_ROLE` | `keccak256("PAUSER_ROLE")` | Emergency halt key |

#### State Variables

| Variable | Type | Description |
|---|---|---|
| `_activityCount` | `mapping(address => uint256)` | Number of activities attributed to each address |
| `_activityAnchors` | `mapping(bytes32 => bool)` | Global registry of anchored hashes (cross-user uniqueness) |
| `_auditCount` | `mapping(address => uint256)` | Number of audit events attributed to each actor — separate, so audit anchors never inflate activity history |
| `_auditAnchors` | `mapping(bytes32 => bool)` | Global registry of anchored audit hashes (separate from activities) |
| `_identityAnchors` | `mapping(address => SharedStructs.IdentityAnchor)` | One-time identity anchor per address |
| `_maxBatchSize` | `uint256` | Current max batch size (admin-adjustable, ≤ 30) |

There is **no on-chain activity list** and **no on-chain points/scores**. Full history is read from `ActivityAnchored` event logs — a deliberate gas optimisation.

#### Constructor

```solidity
constructor(address initialAdmin, address initialRelayer, address initialPauser)
```

Grants `DEFAULT_ADMIN_ROLE`, `RELAYER_ROLE`, and `PAUSER_ROLE` respectively; sets `_maxBatchSize` to 30. All three addresses must be non-zero or deployment reverts with `InvalidAddress()`. `VERIFIED_ROLE` is **not** granted at construction — the admin grants it to vetted addresses.

#### Function Reference

**Anchoring — caller-attributed (`VERIFIED_ROLE` + `whenNotPaused`):**

| Function | Description |
|---|---|
| `anchorActivity(bytes32 activityHash)` | Anchors one hash, attributed to `msg.sender`. Rejects zero and duplicate hashes. |
| `anchorActivityBatch(bytes32[] activityHashes)` | Batch version. Fail-fast: any invalid item reverts the whole batch. |
| `anchorIdentity(bytes32 identityHash)` | One-time identity commitment for `msg.sender`. Second call reverts `IdentityAlreadySet`. Permanent by design — no correction/reset/admin override exists; mistaken anchors are remediated off-chain (e.g. re-issue the user a fresh address). |

**Anchoring — relayer on-behalf (`RELAYER_ROLE` + `whenNotPaused`):**

| Function | Description |
|---|---|
| `anchorActivityFor(address user, bytes32 activityHash)` | Anchors one hash, attributed to `user`. Relayer pays gas. |
| `anchorActivityBatchFor(address user, bytes32[] activityHashes)` | Batch version for one user. |
| `anchorIdentityFor(address user, bytes32 identityHash)` | One-time identity anchor on behalf of `user`. |

**Audit anchoring — internal operational trail (`RELAYER_ROLE` + `whenNotPaused`):**

Internal operational actions (care-plan edits, referral edits, consent-withdrawal reasons) are anchored as tamper-evident proofs in a **separate registry** from user activities, so audit anchors never pollute activity counts or history. Deliberately **relayer-only** — the audit trail is a platform function, so there is no `VERIFIED_ROLE` self-service path. The hash preimage convention (`hashAuditEvent`: actor, action, subjectId, reason, previousStateHash, newStateHash, timestamp, nonce) chains each edit to the record state before and after it.

| Function | Description |
|---|---|
| `anchorAuditFor(address actor, bytes32 auditHash)` | Anchors one audit hash attributed to `actor`. Rejects zero and duplicate hashes. |
| `anchorAuditBatchFor(address actor, bytes32[] auditHashes)` | Batch version. Fail-fast, all-or-nothing, same batch cap. |

**Administration:**

| Function | Role | Description |
|---|---|---|
| `pause()` / `unpause()` | `PAUSER_ROLE` | Halts / resumes all anchoring (activity, identity, and audit). |
| `setMaxBatchSize(uint256 newSize)` | `ADMIN_ROLE` | Sets the live batch cap; must be `1..30`. Emits `MaxBatchSizeUpdated`. |

**View Functions (public, no role required):**

| Function | Returns |
|---|---|
| `getActivityCount(address user)` | Total activities attributed to `user` |
| `isActivityAnchored(bytes32 activityHash)` | Whether the hash has ever been anchored |
| `getAuditCount(address actor)` | Total audit events attributed to `actor` |
| `isAuditAnchored(bytes32 auditHash)` | Whether the audit hash has ever been anchored (separate registry) |
| `getIdentityAnchor(address user)` | `IdentityAnchor { identityHash, timestamp, isSet }` |
| `getMaxBatchSize()` | Current batch cap |

---

### 4.4 Referral System — `ReferralSystem.sol`

**Implements:** `IReferralSystem`
**Inherits:** `AccessControl`, `Pausable`, `ReentrancyGuard`
**Token standard:** ERC-20 via `SafeERC20`; the reward token is **immutable** — fixed at construction, no setter exists.

#### Constants

| Name | Value | Purpose |
|---|---|---|
| `MAX_BATCH_SIZE_LIMIT` | `30` | Hard cap on batch size |
| `REWARD_ROLE` | `keccak256("REWARD_ROLE")` | Backend reward allocation key |
| `RELAYER_ROLE` | `keccak256("RELAYER_ROLE")` | Backend on-behalf registration key |
| `VERIFIED_ROLE` | `keccak256("VERIFIED_ROLE")` | Allowlist for self-service registration |
| `PAUSER_ROLE` | `keccak256("PAUSER_ROLE")` | Emergency halt key |
| `ADMIN_ROLE` | `DEFAULT_ADMIN_ROLE` | Roles, batch registration, batch size |

#### State Variables

| Variable | Type | Description |
|---|---|---|
| `_rewardToken` | `IERC20 immutable` | Reward token, fixed at construction |
| `_userToReferrer` | `mapping(address => address)` | Write-once referral registry |
| `_rewards` | `mapping(address => uint256)` | Pending unclaimed rewards per referrer |
| `_totalAllocated` | `uint256` | Sum of all unclaimed balances (outstanding liability) — kept ≤ funded pool |
| `_referralCounts` | `mapping(address => uint256)` | Users registered under each referrer |
| `_maxBatchSize` | `uint256` | Current max batch size (admin-adjustable, ≤ 30) |

#### Constructor

```solidity
constructor(
    address initialAdmin,     // DEFAULT_ADMIN_ROLE + PAUSER_ROLE
    address initialRewarder,  // REWARD_ROLE
    address initialRelayer,   // RELAYER_ROLE
    address rewardToken_      // immutable ERC-20 reward token
)
```

All four parameters must be non-zero. Emits `RewardTokenSet(rewardToken_)` once at construction.

#### Function Reference

**Referral Registration (all `whenNotPaused`):**

| Function | Access | Description |
|---|---|---|
| `registerReferral(address referrer)` | `VERIFIED_ROLE` | Registers **`msg.sender`** under `referrer` — self-attributed, so a caller can never set another user's referrer. Immutable once set. |
| `registerReferralFor(address user, address referrer)` | `RELAYER_ROLE` | On-behalf registration, mirroring the tracker's relayer pattern. |
| `batchRegisterReferral(address[] users, address[] referrers)` | `ADMIN_ROLE` | Batch registration. Fail-fast, all-or-nothing. |

All paths enforce: non-zero addresses (`InvalidAddress`), no self-referral (`SelfReferral`), write-once (`AlreadyReferralSet`).

**Reward Allocation (`REWARD_ROLE` + `whenNotPaused`):**

| Function | Description |
|---|---|
| `allocateReward(address referrer, uint256 amount)` | Credits a referrer's balance. Zero amount reverts `InvalidInput`. |
| `batchAllocateRewards(address[] referrers, uint256[] amounts)` | Batch credit. Fail-fast — any zero amount reverts the whole batch. |

Every allocation is **solvency-checked**: if the new `_totalAllocated` would exceed the tokens actually held by the contract, the call reverts `InsufficientRewardPool`. Every accrued reward is therefore claimable by construction.

**Reward Claiming & Pool Funding (open access, `nonReentrant`):**

| Function | Description |
|---|---|
| `claimRewards()` | Withdraws the caller's entire balance via CEI + `SafeERC20.safeTransfer`. Deliberately **not** `whenNotPaused` — pausing halts accrual and registration but never traps earned rewards. |
| `depositRewardPool(uint256 amount)` | Pulls tokens into the pool via `safeTransferFrom`. Credits and emits the **actually received** amount (balance delta), making it safe for fee-on-transfer tokens. |

**Administration:**

| Function | Role | Description |
|---|---|---|
| `pause()` / `unpause()` | `PAUSER_ROLE` | Halts / resumes registration and allocation. Claiming stays open. |
| `setMaxBatchSize(uint256 newSize)` | `ADMIN_ROLE` | Sets the live batch cap; must be `1..30`. |

**View Functions (public, no role required):**

| Function | Returns |
|---|---|
| `getReferrer(address user)` | Referrer address or `address(0)` |
| `getRewardBalance(address referrer)` | Pending reward balance |
| `getReferralCount(address referrer)` | Number of registered referees |
| `isRegistered(address user)` | Whether `user` has a referrer set |
| `getRewardToken()` | Address of the immutable reward token |
| `getRewardPoolBalance()` | Total reward tokens held by the contract |
| `getTotalAllocated()` | Outstanding (allocated, unclaimed) liability — never exceeds the pool |
| `getMaxBatchSize()` | Current batch cap |

---

### 4.5 Consent System — `ConsentSystem.sol`

**Implements:** `IConsentSystem`
**Inherits:** `AccessControl`, `Pausable`
**Deployment:** Standard constructor, no proxy

The trust-layer gate for the v2 architecture: before the backend's Context Engine releases any patient context to a participant (doctor, pharmacy, laboratory, …), it checks `isConsentActive`. The chain stores **who consented to share what category with which provider, for what purpose, until when** — never the context itself. `purpose` (bytes32 code) and `dataScopes` (bitmask) are opaque to the contract; their canonical registry lives off-chain (`src/lib/consent.js`, shared with the main backend via `docs/backend-integration-spec.md`).

**Design decisions (recorded in the interface NatSpec):**

- **Re-grantable.** Unlike identity anchors and referral attribution (permanent by design), consent is cyclical: withdraw → later grant again. Each grant is a new immutable record; the full trail lives in events. At most one consent per `(user, recipient, purpose)` is active at a time — granting over an active one reverts `ConsentAlreadyActive` (explicit withdraw-then-grant keeps the audit trail unambiguous), while granting over a withdrawn/expired one succeeds.
- **Recipient is a wallet address** — a specific provider, giving a precise audit trail, consistent with the rest of the suite.
- **Optional expiry.** `expiresAt` (0 = until withdrawn); an expired consent turns inactive with no transaction. The contract is immutable, so this field could not have been added later.
- **Withdrawal is pause-exempt and role-free for the owner** (mirroring `claimRewards`): an emergency halt stops new grants but must never trap a user in a consent they want to revoke.
- **No batch operations.** Consent is granted one user decision at a time; bulk backfills loop the relayer path.

#### Constants

| Name | Value | Purpose |
|---|---|---|
| `ADMIN_ROLE` | `DEFAULT_ADMIN_ROLE` | Role grants |
| `RELAYER_ROLE` | `keccak256("RELAYER_ROLE")` | Backend on-behalf grant/withdraw |
| `VERIFIED_ROLE` | `keccak256("VERIFIED_ROLE")` | Allowlist for self-service granting |
| `PAUSER_ROLE` | `keccak256("PAUSER_ROLE")` | Emergency halt (granting only) |

#### State Variables

| Variable | Type | Description |
|---|---|---|
| `_consentCount` | `uint256` | Total records ever created; ids are 1-based (0 = none) |
| `_consents` | `mapping(uint256 => SharedStructs.ConsentRecord)` | Append-only record store |
| `_latestConsentId` | `mapping(address => mapping(address => mapping(bytes32 => uint256)))` | user → recipient → purpose → most recent grant id |
| `_userConsentCount` | `mapping(address => uint256)` | Records ever created per user |

#### Constructor

```solidity
constructor(address initialAdmin, address initialRelayer, address initialPauser)
```

All three non-zero or the deployment reverts `InvalidAddress()`. `VERIFIED_ROLE` is not granted at construction.

#### Function Reference

**Granting (`whenNotPaused`):**

| Function | Access | Description |
|---|---|---|
| `grantConsent(recipient, purpose, dataScopes, expiresAt)` | `VERIFIED_ROLE` | Grants from `msg.sender`; returns the new `consentId`. |
| `grantConsentFor(user, recipient, purpose, dataScopes, expiresAt)` | `RELAYER_ROLE` | On-behalf grant attributed to `user`. |

Validation on all paths: non-zero recipient (`InvalidAddress`), no self-consent (`SelfConsent`), non-zero purpose and scopes (`InvalidInput`), expiry not in the past (`InvalidInput`), no active duplicate (`ConsentAlreadyActive`).

**Withdrawal (pause-exempt):**

| Function | Access | Description |
|---|---|---|
| `withdrawConsent(consentId)` | Owner (no role) | Stamps `withdrawnAt`; record preserved for audit. |
| `withdrawConsentFor(user, consentId)` | `RELAYER_ROLE` | On-behalf; reverts `NotConsentOwner` unless `user` owns the record. |

**Administration:** `pause()` / `unpause()` (`PAUSER_ROLE`) — halts granting only.

**View Functions (public):**

| Function | Returns |
|---|---|
| `isConsentActive(user, recipient, purpose, dataScopes)` | **The gate.** True iff an unwithdrawn, unexpired consent covers *every* requested scope flag (subset semantics); false for zero scopes |
| `getConsent(consentId)` | Full `ConsentRecord` (zeroed struct if nonexistent) |
| `getActiveConsentId(user, recipient, purpose)` | Id of the currently active consent, or 0 |
| `getConsentCount()` | Total records ever created |
| `getUserConsentCount(user)` | Records ever created by `user` |

---

### 4.6 Care Points Ledger — `CarePointsLedger.sol`

**Implements:** `ICarePointsLedger`
**Inherits:** `AccessControl`, `Pausable`
**Deployment:** Standard constructor, no proxy

The docs' "Reward Ledger" made concrete: transparent, auditable, non-manipulable points for **both audiences** — users earn Care Points (medication adherence, follow-up completion, screenings, daily participation, care-plan completion) and providers earn growth incentives (referrals, onboarding, recruitment, coordination) — distinguished by the `reason` code on every entry. Referral **token commissions** remain in `ReferralSystem`; this ledger is a separate deployment with its own pause domain.

**Design decisions (recorded in the interface NatSpec):**

- **Pure points ledger — no token.** Points are earned and redeemed (spent on services, platform-internal); they are never withdrawable tokens. No token-economy commitment is forced now.
- **Append-only, no clawback.** The only debit path is a user-authorized redemption; no admin function can reduce a balance. The "No clawback" unit test asserts the mutable interface is exactly the known function set. Fraud is remediated off-chain (stop future earning).
- **Redemption is `whenNotPaused` — a deliberate deviation from `claimRewards`' pause exemption.** Referral claims stay open while paused because they withdraw solvency-backed tokens the user is owed. Here, with no clawback, pause is the *only* containment if the `REWARD_ROLE` key is compromised and mints points: it must freeze both earning **and** spending until roles are re-keyed.
- **Per-account invariant:** `balance == totalEarned − totalRedeemed`, fuzz-verified.
- Reason codes are opaque `bytes32`; the canonical registry lives off-chain (`src/lib/points.js`) — extend by appending, never repurpose.

#### Constants

| Name | Value | Purpose |
|---|---|---|
| `MAX_BATCH_SIZE_LIMIT` | `30` | Hard cap on batch size |
| `ADMIN_ROLE` | `DEFAULT_ADMIN_ROLE` | Roles, batch size |
| `REWARD_ROLE` | `keccak256("REWARD_ROLE")` | Backend reward engine (earning) |
| `RELAYER_ROLE` | `keccak256("RELAYER_ROLE")` | On-behalf redemption (user-initiated, relayed) |
| `VERIFIED_ROLE` | `keccak256("VERIFIED_ROLE")` | Self-service redemption allowlist |
| `PAUSER_ROLE` | `keccak256("PAUSER_ROLE")` | Emergency halt (earning **and** redemption) |

#### State Variables

| Variable | Type | Description |
|---|---|---|
| `_balances` | `mapping(address => uint256)` | Current spendable balance |
| `_totalEarned` | `mapping(address => uint256)` | Lifetime points earned |
| `_totalRedeemed` | `mapping(address => uint256)` | Lifetime points redeemed |
| `_maxBatchSize` | `uint256` | Current max batch size (admin-adjustable, ≤ 30) |

#### Constructor

```solidity
constructor(address initialAdmin, address initialRewarder, address initialRelayer)
```

`initialAdmin` also receives `PAUSER_ROLE`. All three non-zero or deployment reverts `InvalidAddress()`. `VERIFIED_ROLE` is not granted at construction.

#### Function Reference

**Earning (`REWARD_ROLE` + `whenNotPaused`):**

| Function | Description |
|---|---|
| `earnPoints(account, amount, reason)` | Credits points; emits `PointsEarned` with the running balance. |
| `batchEarnPoints(accounts[], amounts[], reasons[])` | Per-item reasons; fail-fast, all-or-nothing, triple array parity. |

**Redemption (`whenNotPaused` — see design note):**

| Function | Access | Description |
|---|---|---|
| `redeemPoints(amount, reason)` | `VERIFIED_ROLE` | Spends the caller's own points. |
| `redeemPointsFor(account, amount, reason)` | `RELAYER_ROLE` | User-initiated redemption, backend-relayed. Reverts `InsufficientPoints` on overdraw — balances never go negative. |

**Administration:** `pause()` / `unpause()` (`PAUSER_ROLE`), `setMaxBatchSize` (`ADMIN_ROLE`).

**View Functions (public):**

| Function | Returns |
|---|---|
| `getPointsBalance(account)` | Current spendable balance |
| `getTotalEarned(account)` | Lifetime earned (the docs' "Points Earned") |
| `getTotalRedeemed(account)` | Lifetime redeemed (the docs' "Points Redeemed") |
| `getMaxBatchSize()` | Current batch cap |

---

## 5. Access Control & Roles

Both contracts use OpenZeppelin's `AccessControl` (role-based) rather than `Ownable`, providing multiple simultaneous role holders, role revocation without transferring full ownership, and separation of operational and administrative privileges.

### Role Matrix

| Role | `bytes32` Identifier | `MedesyActivityTracker` | `ReferralSystem` | `ConsentSystem` | `CarePointsLedger` |
|---|---|---|---|---|---|
| `DEFAULT_ADMIN_ROLE` (`ADMIN_ROLE`) | `bytes32(0)` | `setMaxBatchSize`, role grants | `batchRegisterReferral`, `setMaxBatchSize`, role grants | Role grants | `setMaxBatchSize`, role grants |
| `RELAYER_ROLE` | `keccak256("RELAYER_ROLE")` | On-behalf anchoring (`*For` functions, incl. audit) | On-behalf registration (`registerReferralFor`) | On-behalf grant/withdraw (`*For` functions) | On-behalf redemption (`redeemPointsFor`) |
| `VERIFIED_ROLE` | `keccak256("VERIFIED_ROLE")` | Self-service anchoring | Self-service registration | Self-service granting | Self-service redemption |
| `PAUSER_ROLE` | `keccak256("PAUSER_ROLE")` | `pause` / `unpause` | `pause` / `unpause` (granted to admin at construction) | `pause` / `unpause` (granting only) | `pause` / `unpause` (granted to admin at construction) |
| `REWARD_ROLE` | `keccak256("REWARD_ROLE")` | — | `allocateReward`, `batchAllocateRewards` | — | `earnPoints`, `batchEarnPoints` |

### Privilege Separation Rationale

| Design Decision | Justification |
|---|---|
| `RELAYER_ROLE` separate from `DEFAULT_ADMIN_ROLE` | A compromised backend signing key cannot grant roles or change system parameters |
| `PAUSER_ROLE` separate from `DEFAULT_ADMIN_ROLE` | Operations can halt anchoring in an emergency without holding full administrative keys |
| `REWARD_ROLE` separate from `DEFAULT_ADMIN_ROLE` | The reward calculation service cannot administer roles; the solvency cap also prevents it allocating beyond the funded pool |
| Self-service paths gated by `VERIFIED_ROLE` | Activity hashes are globally unique; an open self-service path would let anonymous callers front-run/grief legitimate hashes. The allowlist closes this while preserving self-custody for vetted users |
| Self-registration is self-attributed only | `registerReferral(referrer)` writes `msg.sender`'s referrer — a verified caller can never set *another* user's referrer |
| `batchRegisterReferral` gated to admin | Prevents bulk spam registrations from arbitrary parties |

### Role Administration

`DEFAULT_ADMIN_ROLE` is self-administering in OpenZeppelin's `AccessControl`: it can grant and revoke any role, including itself. In production, this role must be held by a multi-signature wallet (e.g., Safe) — not a single EOA — with the deployer's role revoked post-deployment. See §9.

---

## 6. Event Log

### MedesyActivityTracker Events

| Event | Indexed | Non-Indexed | Emitted By | Trigger |
|---|---|---|---|---|
| `ActivityAnchored` | `user`, `activityHash` | `timestamp` | all anchor-activity functions (per item in batches) | Activity hash recorded |
| `IdentityAnchored` | `user`, `identityHash` | `timestamp` | `anchorIdentity`, `anchorIdentityFor` | One-time identity commitment set |
| `AuditAnchored` | `actor`, `auditHash` | `timestamp` | `anchorAuditFor`, `anchorAuditBatchFor` (per item) | Internal audit event recorded — distinct from `ActivityAnchored` so indexers separate user activity from the operational audit trail |
| `MaxBatchSizeUpdated` | — | `oldSize`, `newSize` | `setMaxBatchSize` | Batch cap changed |

### ReferralSystem Events

| Event | Indexed | Non-Indexed | Emitted By | Trigger |
|---|---|---|---|---|
| `ReferralRegistered` | `user`, `referrer` | — | all registration paths (per item in batches) | Immutable referral link set |
| `RewardsAllocated` | `referrer` | `amount`, `newTotal` | `allocateReward`, `batchAllocateRewards` (per item) | Backend credits balance |
| `RewardsClaimed` | `referrer` | `amount` | `claimRewards` | Referrer withdraws tokens |
| `RewardTokenSet` | `token` | — | constructor (once) | Immutable reward token fixed |
| `RewardPoolDeposited` | `depositor` | `amount` (actually received, net of any transfer fee) | `depositRewardPool` | Pool funded |
| `MaxBatchSizeUpdated` | — | `oldSize`, `newSize` | `setMaxBatchSize` | Batch cap changed |

> **Note on `RewardsAllocated.newTotal`:** the running balance is emitted with each allocation, so off-chain indexers can reconstruct any referrer's complete balance history from events alone — no on-chain state queries needed.

> **Note on activity history:** the tracker stores no activity list. `ActivityAnchored` event logs, filtered by the indexed `user`, **are** the history — this is how the backend's `ActivityService.getActivities` works.

### ConsentSystem Events

| Event | Indexed | Non-Indexed | Emitted By | Trigger |
|---|---|---|---|---|
| `ConsentGranted` | `consentId`, `user`, `recipient` | `purpose`, `dataScopes`, `expiresAt` | `grantConsent`, `grantConsentFor` | New consent record created |
| `ConsentWithdrawn` | `consentId`, `user`, `recipient` | `purpose` | `withdrawConsent`, `withdrawConsentFor` | Consent withdrawn by/for its owner |

> The indexed `consentId` joins each `ConsentWithdrawn` to its `ConsentGranted`; filtering by `user` powers the user's trust dashboard, and by `recipient` a provider's access-audit view. Together the two events are the complete consent audit trail.

### CarePointsLedger Events

| Event | Indexed | Non-Indexed | Emitted By | Trigger |
|---|---|---|---|---|
| `PointsEarned` | `account`, `reason` | `amount`, `newBalance` | `earnPoints`, `batchEarnPoints` (per item) | Points credited |
| `PointsRedeemed` | `account`, `reason` | `amount`, `newBalance` | `redeemPoints`, `redeemPointsFor` | Points spent on a service |
| `MaxBatchSizeUpdated` | — | `oldSize`, `newSize` | `setMaxBatchSize` | Batch cap changed |

> The indexed `reason` lets indexers segment the ledger by incentive stream (adherence vs. provider referrals vs. redemptions) without extra state reads; `newBalance` gives running-balance reconstruction from events alone — the docs' "Transaction History" requirement.

---

## 7. Security Design

### 7.1 Reentrancy Protection — `ReentrancyGuard` + CEI Pattern

`ReferralSystem.claimRewards()` performs an outbound ERC-20 transfer to an externally-supplied address. It is protected by two independent layers:

**Layer 1 — Checks-Effects-Interactions (CEI):** the referrer's balance is zeroed and `_totalAllocated` reduced *before* the `safeTransfer` call. A re-entrant call would find a zero balance and revert with `NoRewardsToClaim`.

**Layer 2 — `nonReentrant` modifier:** OpenZeppelin's `ReentrancyGuard` locks on entry; any re-entrant call reverts immediately.

```solidity
// CEI: effects before interaction
_rewards[referrer] = 0;
_totalAllocated -= amount;
_rewardToken.safeTransfer(referrer, amount);
```

`depositRewardPool` is also `nonReentrant`. The activity tracker makes no external calls, so it deliberately carries no `ReentrancyGuard`.

### 7.2 SafeERC20 — Non-Standard Token Protection

All ERC-20 operations use OpenZeppelin's `SafeERC20` (`safeTransfer` / `safeTransferFrom`), guarding against tokens that return `false` instead of reverting (e.g., USDT). Additionally, `depositRewardPool` measures the **actual balance delta** rather than trusting the requested amount, so fee-on-transfer or rebasing tokens cannot create false accounting: the pool is credited (and the event reports) only what actually arrived.

### 7.3 Reward Solvency Invariant

`_totalAllocated` tracks the total outstanding (unclaimed) reward liability. Every allocation checks `newTotalAllocated <= _rewardToken.balanceOf(address(this))` and reverts `InsufficientRewardPool` otherwise. Combined with `claimRewards` decrementing it, this maintains the invariant:

> **Every allocated reward is always backed by tokens the contract actually holds.**

A referrer can never be shown a balance that would fail to pay out.

### 7.4 Hash Uniqueness — Global Activity Anchor Registry

The `_activityAnchors` mapping maintains a global set of all anchored hashes. No hash can be anchored twice — for any user — reverting `DuplicateActivityAnchor`. The backend folds a timestamp and nonce into each hashed payload so repeated activities of the same type produce distinct fingerprints. Because uniqueness is global, self-service anchoring is gated by `VERIFIED_ROLE`: an open path would let an anonymous caller anchor (front-run) someone else's hash and grief the legitimate submission.

### 7.5 Immutable Attribution — Referrals and Identity

`_userToReferrer[user]` is written once (`AlreadyReferralSet` guard) and never cleared or overwritten — there is deliberately no admin override. Likewise an address's `IdentityAnchor` is set exactly once (`IdentityAlreadySet`). An editable "immutable" record would defeat the tamper-resistance guarantee, so **no correction path exists on-chain**; mistaken anchors are remediated off-chain (the off-chain layer is the source of truth and can, e.g., re-issue the user a fresh address).

### 7.6 Batch Safety — Hard Cap and Fail-Fast Validation

All batch functions validate in a consistent order before any state change:

```
1. if (length == 0)              revert EmptyBatch();
2. if (length > _maxBatchSize)   revert BatchLimitExceeded();
3. if (parallel length mismatch) revert NoArrayParity();
4. // — only then — enter the loop
```

All batches are **all-or-nothing**: any invalid item (zero hash, duplicate, zero amount, zero address…) reverts the entire batch — no partial application, no silent skips. The live cap is admin-adjustable via `setMaxBatchSize` but hard-limited to `MAX_BATCH_SIZE_LIMIT = 30`, keeping worst-case gas bounded.

### 7.7 Pause Semantics

Pausing (`PAUSER_ROLE`) halts anchoring, registration, allocation, and consent granting — the write paths. Two functions are deliberately **exempt**: `ReferralSystem.claimRewards` (an emergency halt must never trap rewards a referrer has already earned) and `ConsentSystem.withdrawConsent`/`withdrawConsentFor` (a halt must never trap a user in a consent they want to revoke). The exemptions share one principle: pause can freeze what the platform does, never what the user is owed.

### 7.8 ERC-165 Interface Introspection

Both contracts override `supportsInterface`, so tooling can verify compatibility before integrating:

```solidity
supportsInterface(type(IMedesyActivityTracker).interfaceId) // → true (tracker)
supportsInterface(type(IReferralSystem).interfaceId)        // → true (referral)
supportsInterface(type(IConsentSystem).interfaceId)         // → true (consent)
supportsInterface(type(IAccessControl).interfaceId)         // → true (all)
```

### 7.9 Immutable Deployment

No proxy pattern. There is no implementation address that could be swapped to alter behaviour post-deployment. No upgrade keys to protect, no storage-layout collisions, no delegatecall attack surface.

### 7.10 Property-Based Fuzzing

Beyond the Hardhat unit suite, `test/MedesyActivityTracker.t.sol`, `test/ConsentSystem.t.sol`, and `test/CarePointsLedger.t.sol` are **Echidna** property-test contracts (config in `echidna.yaml`) asserting core invariants under random call sequences — for consent: an inactive (withdrawn/expired) consent is never reported active, at most one consent per (user, recipient, purpose) is active at a time, records are append-only, and zero scopes never pass the gate; for the points ledger: `balance == totalEarned − totalRedeemed` always holds, overdraws always revert without side effects, and earning never touches the redeemed counter.

---

## 8. Data Flow Diagrams

### Activity Anchoring Flow (relayer on-behalf — the standard backend path)

```
Backend detects validated health activity
  │
  ├─ Build off-chain record { userId, activityType, points, timestamp, nonce }
  ├─ activityHash = keccak256(canonical JSON of record)      (src/lib/hash.js)
  ├─ Resolve user's wallet address                            (WalletService)
  │
  └─ Relayer calls anchorActivityFor(userWallet, activityHash)
        │
        ├─ [RELAYER_ROLE check]
        ├─ [whenNotPaused check]
        ├─ if user == address(0)          → revert InvalidAddress()
        ├─ if activityHash == bytes32(0)  → revert InvalidActivityHash()
        ├─ if already anchored            → revert DuplicateActivityAnchor()
        ├─ _activityAnchors[hash] = true
        ├─ _activityCount[user] += 1
        └─ emit ActivityAnchored(user, hash, block.timestamp)

History reads: filter ActivityAnchored events by user  (ActivityService)
Count reads:   getActivityCount(user)
```

### Audit Anchoring Flow (internal operational trail)

```
Backend records an operational action (e.g. doctor edits a care plan)
  │
  ├─ Build audit record { actor, action, subjectId, reason,
  │                       previousStateHash, newStateHash, timestamp, nonce }
  ├─ auditHash = hashAuditEvent(record)                    (src/lib/hash.js)
  │    · previousStateHash/newStateHash chain the edit to the record state
  │      before and after it — the full edit history is verifiable
  │
  └─ Relayer calls anchorAuditFor(actorWallet, auditHash)
        │
        ├─ [RELAYER_ROLE + whenNotPaused]  (relayer-only: no self-service path)
        ├─ if actor == address(0)      → revert InvalidAddress()
        ├─ if auditHash == bytes32(0)  → revert InvalidAuditHash()
        ├─ if already anchored         → revert DuplicateAuditAnchor()
        ├─ _auditAnchors[hash] = true      (separate registry from activities)
        ├─ _auditCount[actor] += 1
        └─ emit AuditAnchored(actor, hash, block.timestamp)

History reads: filter AuditAnchored events by actor
```

### Identity Anchoring Flow (one-time)

```
Relayer calls anchorIdentityFor(userWallet, identityHash)
  │
  ├─ [RELAYER_ROLE + whenNotPaused]
  ├─ if identityHash == bytes32(0) → revert InvalidInput()
  ├─ if anchor.isSet               → revert IdentityAlreadySet()
  ├─ store { identityHash, block.timestamp, isSet: true }
  └─ emit IdentityAnchored(user, identityHash, block.timestamp)

(No unlink/update exists — permanent by design; corrections happen off-chain.)
```

### Referral Registration & Reward Claim Flow

```
User signs up via Medesy app with a referral
  │
  └─ Relayer calls registerReferralFor(userWallet, referrerWallet)
        │
        ├─ [RELAYER_ROLE + whenNotPaused]
        ├─ if user or referrer == address(0) → revert InvalidAddress()
        ├─ if user == referrer               → revert SelfReferral()
        ├─ if already registered             → revert AlreadyReferralSet()
        ├─ _userToReferrer[user] = referrer   ← immutable from this point
        ├─ _referralCounts[referrer] += 1
        └─ emit ReferralRegistered(user, referrer)

[Later — after off-chain reward calculation cycle]

Backend calls batchAllocateRewards([referrers], [amounts])
  │
  ├─ [REWARD_ROLE + whenNotPaused]
  ├─ Pre-loop: EmptyBatch / BatchLimitExceeded / NoArrayParity
  └─ For each pair:
        ├─ if amount == 0                          → revert InvalidInput()
        ├─ if _totalAllocated + amount > pool bal. → revert InsufficientRewardPool()
        ├─ _totalAllocated += amount
        ├─ _rewards[referrer] += amount
        └─ emit RewardsAllocated(referrer, amount, newTotal)

Referrer calls claimRewards()                    (works even while paused)
  │
  ├─ [nonReentrant lock acquired]
  ├─ amount = _rewards[msg.sender]
  ├─ if amount == 0 → revert NoRewardsToClaim()
  ├─ _rewards[msg.sender] = 0                    ← CEI: effects first
  ├─ _totalAllocated -= amount
  ├─ _rewardToken.safeTransfer(msg.sender, amount)
  └─ emit RewardsClaimed(msg.sender, amount)
```

### Consent Grant, Gate & Withdrawal Flow

```
User approves sharing (WhatsApp / app) — e.g. medical history with Dr. A for a consultation
  │
  └─ Relayer calls grantConsentFor(userWallet, drA, PURPOSE_CONSULTATION,
                                   MEDICAL_HISTORY | LAB_RESULTS, expiresAt)
        │
        ├─ [RELAYER_ROLE + whenNotPaused]
        ├─ validation: recipient ≠ 0, user ≠ recipient, purpose & scopes ≠ 0,
        │              expiry not in past, no active duplicate for the triple
        ├─ consentId = ++count; record stored (append-only)
        └─ emit ConsentGranted(consentId, user, drA, purpose, scopes, expiresAt)

[Every context hand-off — the Context Engine's gate]

isConsentActive(userWallet, drA, PURPOSE_CONSULTATION, MEDICAL_HISTORY)
  ├─ false if never granted, withdrawn, expired, or scope not covered
  └─ true  → backend releases ONLY the covered context to the recipient

[User changes their mind]

withdrawConsent(consentId)          (owner; works even while paused)
  ├─ stamps withdrawnAt — record preserved for audit, never deleted
  └─ emit ConsentWithdrawn(consentId, user, drA, purpose)

[Later: user returns to Dr. A] → grantConsentFor(...) succeeds again (new record,
                                  new consentId — the full trail stays in events)
```

### Care Points Earn & Redeem Flow

```
User completes a care behaviour (e.g. 30-day medication adherence)
  │
  ├─ Backend reward engine validates completion off-chain (rules stay off-chain)
  │
  └─ Reward key calls earnPoints(userWallet, 500, MEDICATION_ADHERENCE)
        │
        ├─ [REWARD_ROLE + whenNotPaused]
        ├─ validation: account ≠ 0, amount ≠ 0, reason ≠ 0
        ├─ _balances[user] += 500;  _totalEarned[user] += 500
        └─ emit PointsEarned(user, 500, reason, newBalance)

[User spends points on a service]

Relayer calls redeemPointsFor(userWallet, 200, CONSULTATION_DISCOUNT)
  │
  ├─ [RELAYER_ROLE + whenNotPaused]   ← paused = frozen (fraud containment;
  │                                      no clawback exists — see §4.6)
  ├─ if amount > balance → revert InsufficientPoints()
  ├─ _balances[user] -= 200;  _totalRedeemed[user] += 200
  └─ emit PointsRedeemed(user, 200, reason, newBalance)

Ledger views: getPointsBalance / getTotalEarned / getTotalRedeemed
Invariant:    balance == totalEarned − totalRedeemed   (fuzz-verified)
```

---

## 9. Deployment Reference

### Constructor Parameters

**`MedesyActivityTracker`**
```solidity
constructor(
    address initialAdmin,    // Multi-sig wallet — DEFAULT_ADMIN_ROLE
    address initialRelayer,  // Backend signing key — RELAYER_ROLE
    address initialPauser    // Ops key — PAUSER_ROLE
)
```

**`ReferralSystem`**
```solidity
constructor(
    address initialAdmin,     // Multi-sig wallet — DEFAULT_ADMIN_ROLE + PAUSER_ROLE
    address initialRewarder,  // Backend reward engine key — REWARD_ROLE
    address initialRelayer,   // Backend registration key — RELAYER_ROLE
    address rewardToken_      // ERC-20 reward token — immutable, no setter exists
)
```

> The reward token **cannot be changed after deployment**. Choose it deliberately.

**`ConsentSystem`**
```solidity
constructor(
    address initialAdmin,    // Multi-sig wallet — DEFAULT_ADMIN_ROLE
    address initialRelayer,  // Backend signing key — RELAYER_ROLE
    address initialPauser    // Ops key — PAUSER_ROLE
)
```

**`CarePointsLedger`**
```solidity
constructor(
    address initialAdmin,     // Multi-sig wallet — DEFAULT_ADMIN_ROLE + PAUSER_ROLE
    address initialRewarder,  // Backend reward engine key — REWARD_ROLE
    address initialRelayer    // Backend redemption key — RELAYER_ROLE
)
```

### Deploy Commands

```bash
npm run deploy            # all four contracts → Base Mainnet
npm run deploy:testnet    # all four contracts → Base Sepolia
npm run deploy:activity   # tracker only     → Base Mainnet   (:testnet variant exists)
npm run deploy:referral   # referral only    → Base Mainnet   (:testnet variant exists)
npm run deploy:consent    # consent only     → Base Mainnet   (:testnet variant exists)
npm run deploy:carepoints # care points only → Base Mainnet   (:testnet variant exists)
```

Deploy scripts read all constructor addresses from environment variables (`DEPLOY_ADMIN`, `DEPLOY_RELAYER`, `DEPLOY_PAUSER`, `DEPLOY_REWARDER`, `REWARD_TOKEN_ADDRESS` — see `.env.example`) and validate them before any network call. Guard rails enforced by `scripts/lib/deploy-utils.js`:

- Missing or malformed addresses abort with an error naming the exact variable.
- On **Base Mainnet**, `DEPLOY_ADMIN` must be a deployed contract (the Gnosis Safe) — an EOA admin refuses to deploy. On testnets an EOA admin only warns.
- `REWARD_TOKEN_ADDRESS` must have code on any live network (it is immutable post-deploy).
- After deployment, role custody is verified on-chain: every role sits with its intended address and the deployer holds nothing.

### Recommended Deployment Checklist

1. **Deploy `MedesyActivityTracker`** with the multi-sig as `initialAdmin`.
2. **Deploy `ReferralSystem`** with the multi-sig as `initialAdmin` and the final ERC-20 token address.
3. **Deploy `ConsentSystem`** with the multi-sig as `initialAdmin`.
4. **Deploy `CarePointsLedger`** with the multi-sig as `initialAdmin`.
5. **Verify source code** on Basescan for all contracts (`npx hardhat verify --network base <address> <ctor args>`).
6. **Grant `VERIFIED_ROLE`** to any vetted self-service addresses (none are granted at construction).
7. **Fund the reward pool** — approve, then call `depositRewardPool(amount)`; confirm `getRewardPoolBalance()`.
8. **Transfer `DEFAULT_ADMIN_ROLE`** from the deployer EOA to the multi-sig if they differ.
9. **Revoke the deployer's roles** so the multi-sig is the sole admin (verify with `hasRole`).

### OpenZeppelin Dependencies

```
@openzeppelin/contracts ^5.x
  ├── access/AccessControl.sol
  ├── utils/Pausable.sol
  ├── utils/ReentrancyGuard.sol
  ├── token/ERC20/IERC20.sol
  └── token/ERC20/utils/SafeERC20.sol
```

### Test & Tooling Commands

```bash
npx hardhat compile                       # compile contracts
npx hardhat test                          # full unit suite (Mocha/Chai)
npx hardhat test --grep "claimRewards"    # single test by name
echidna test/MedesyActivityTracker.t.sol --contract TestMedesyActivityTracker --config echidna.yaml
echidna test/ConsentSystem.t.sol --contract TestConsentSystem --config echidna.yaml
echidna test/CarePointsLedger.t.sol --contract TestCarePointsLedger --config echidna.yaml
docker compose up                         # Prometheus (:9090) + Grafana (:3000)
```

> `npm test` runs `scripts/test-flow.js` — a live-network integration script, **not** the unit suite. Use `npx hardhat test` for units.

---

## 10. Key Design Decisions & Trade-offs

| Decision | Chosen Approach | Alternative Considered | Rationale |
|---|---|---|---|
| Deployment model | Immutable constructor | Transparent/UUPS proxy | Simpler security model, no upgrade key risk, easier auditing |
| Access control | `AccessControl` (roles) | `Ownable2Step` | Multiple key holders per role; cleaner privilege separation |
| Activity history | Event logs only | On-chain array/mapping of records | Order-of-magnitude cheaper anchoring; events are equally tamper-proof and indexable |
| Points & scores | Off-chain (folded into the hash preimage) | On-chain score accumulation | Reward logic evolves; immutable bytecode shouldn't encode business rules. The hash still commits to the point value |
| Audit trail | Sibling event + separate registry in the tracker | Dedicated Audit contract / reuse `ActivityAnchored` | Same anchoring primitive, one deployment; distinct event + storage keep audit events out of user activity history and cleanly indexable |
| Audit access | Relayer-only (no `VERIFIED_ROLE` path) | Self-service like activities | The internal audit trail is a platform function — individuals don't self-report operational edits |
| Identity | One-time `bytes32` commitment per address | On-chain userId↔wallet registry | No PII on-chain; the mapping is backend state, the chain holds only the commitment proof |
| Self-service access | `VERIFIED_ROLE` allowlist | Fully open | Global hash uniqueness makes open anchoring front-runnable/griefable; allowlist preserves self-custody for vetted users |
| Attribution | Relayer `*For` functions attribute to the user | Relayer anchors as itself | Proofs must belong to the patient/referrer on-chain, while the relayer pays gas |
| Reward calculation | Off-chain engine, on-chain settlement | Fully on-chain formula | Healthcare rewards depend on complex, evolving business rules not suited to immutable bytecode |
| Reward token | Immutable, set at construction | Admin-swappable setter | A swappable token would let an admin redenominate live unclaimed balances — an unacceptable trust hole |
| Reward solvency | Allocation capped to funded pool | Unchecked accrual | Guarantees every visible balance is claimable; removes "IOU" risk entirely |
| Claiming while paused | `claimRewards` exempt from pause | Full-contract pause | An emergency halt must never trap already-earned rewards |
| Referral & identity mutability | Write-once, no admin override | Admin-correctable | Non-repudiable attribution is the core trust guarantee; corrections happen off-chain |
| Consent mutability | Withdraw + re-grant as new records | Permanent like identity/referral | Consent is cyclical by nature (GDPR-style); append-only records + events preserve the full audit trail |
| Consent recipient | Specific wallet address | Provider-category codes | Precise "who accessed what" audit trail; consistent with the address-based suite |
| Consent expiry | Optional `expiresAt` per grant | Withdrawal-only | Time-bound consent is common in healthcare; the immutable contract couldn't gain the field later |
| Consent duplicate policy | Revert while an active grant exists | Silent replace | Explicit withdraw-then-grant keeps the audit trail unambiguous |
| Consent withdrawal access | Owner, role-free, pause-exempt | VERIFIED_ROLE-gated | A user must never be trapped in a consent they want to revoke (mirrors claim-while-paused) |
| Care Points representation | Pure points ledger, no token | ERC-20-backed claims / extend ReferralSystem | Matches the docs' ledger spec exactly; no token-economy commitment forced; independent pause domain from referral commissions |
| Care Points scope | One ledger, users + providers, reason codes | Separate contracts per audience | Provider growth incentives are also points-denominated in the docs; the indexed `reason` segments streams |
| Care Points clawback | None — append-only earn/redeem | Admin adjustment path | "Non-manipulable" is the trust claim; fraud is remediated off-chain, mirroring referral rewards |
| Care Points pause scope | Redemption frozen too (`whenNotPaused`) | Pause-exempt like `claimRewards` | With no clawback, pause is the only containment for a compromised reward key — it must stop spending of fraudulent points, not just minting |
| Batch cap | Hard 30-item limit, admin can lower | Unbounded or raisable | Predictable worst-case gas; prevents DoS; deterministic for schedulers |
| Batch failure mode | Fail-fast, all-or-nothing | Skip invalid items | Partial application and silent skips corrupt reconciliation; a revert is unambiguous |
| Token transfers | `SafeERC20` + balance-delta deposits | Raw `transfer`/`transferFrom` | Guards non-standard and fee-on-transfer tokens; industry standard |
| Reentrancy (Referral) | CEI + `nonReentrant` | CEI only | Defence in depth; the second layer eliminates an entire class of callback attacks for ~200 gas |
| Event design (`newTotal`) | `RewardsAllocated` includes running total | Separate balance query | Indexers reconstruct history without extra RPC calls |

---

*Document version: reconciled 2026-07-05 (phase 7 — adds `CarePointsLedger`). If contract interfaces change, update this document in the same PR — every function, event, and error named here must exist verbatim in `contracts/`.*
