# Backend Integration Spec — Medesy Contract Suite

**Audience:** the main backend codebase team (owner: Seyi).
**From:** blockchain/trust layer (owner: Akay).
**Status:** v4 — covers `MedesyActivityTracker` (including audit anchoring, §1a), `ReferralSystem`, `ConsentSystem` (§6), and `CarePointsLedger` (§7).

This repo (`medesy-activity-tracker-system`) contains the smart contracts, deployment tooling, and a development test harness (`src/`). The harness demonstrates the integration flow but **is not production code** — this document specifies what the production backend must implement, including the places where it must deliberately *not* copy the harness.

---

## 1. Integration Surface

### Contracts & networks

| Item | Value |
|---|---|
| Networks | Base Sepolia `84532` (staging) → Base Mainnet `8453` (production) |
| RPC | `https://sepolia.base.org` / `https://mainnet.base.org` |
| `MedesyActivityTracker` address | _TBD — filled in per network after deployment_ |
| `ReferralSystem` address | _TBD — filled in per network after deployment_ |
| `ConsentSystem` address | _TBD — filled in per network after deployment_ |
| `CarePointsLedger` address | _TBD — filled in per network after deployment_ |
| ABI | `src/abi.js` in this repo (or compile `contracts/` with Hardhat and use the artifacts) |

### Roles the backend's keys hold

| Backend key | On-chain role | Can do | Cannot do |
|---|---|---|---|
| Relayer key | `RELAYER_ROLE` (all four contracts) | `anchorActivityFor`, `anchorActivityBatchFor`, `anchorIdentityFor`, `anchorAuditFor`, `anchorAuditBatchFor`, `registerReferralFor`, `grantConsentFor`, `withdrawConsentFor`, `redeemPointsFor` | Grant roles, change parameters, pause, allocate rewards, earn points |
| Reward engine key | `REWARD_ROLE` (ReferralSystem + CarePointsLedger) | `allocateReward`, `batchAllocateRewards` (solvency-capped to the funded pool); `earnPoints`, `batchEarnPoints` | Anything else — note it can mint points with **no clawback**, so this key's compromise blast radius grew in v4: pause is the containment (see §7) |

Keep these as **two separate keys**. Neither ever holds `DEFAULT_ADMIN_ROLE` — admin is a Gnosis Safe (see `docs/admin-custody-and-incident-response.md`). If either key is compromised, the Safe revokes just that role; the other key and the admin remain unaffected.

### Write API the backend calls

```solidity
// Activity proofs — attributed on-chain to `user`, relayer pays gas
anchorActivityFor(address user, bytes32 activityHash)
anchorActivityBatchFor(address user, bytes32[] activityHashes)   // ≤ getMaxBatchSize() (≤30), all distinct

// One-time identity commitment per address (second call reverts IdentityAlreadySet)
anchorIdentityFor(address user, bytes32 identityHash)

// Referral attribution — write-once, immutable, no correction path on-chain
registerReferralFor(address user, address referrer)

// Reward settlement (REWARD_ROLE key)
allocateReward(address referrer, uint256 amount)
batchAllocateRewards(address[] referrers, uint256[] amounts)     // fail-fast: any zero amount reverts all
```

Failure semantics the backend must handle: batches are **all-or-nothing** (one duplicate hash reverts the whole batch — resubmit without the offending item); `DuplicateActivityAnchor` means the fingerprint was already anchored; `InsufficientRewardPool` means allocation would exceed the funded pool (fund via `depositRewardPool` first); `EnforcedPause` means writes are halted (claims stay open).

### 1a. Audit anchoring — the internal operational trail

Every significant operational action (care-plan edit, referral edit, consent withdrawal with its reason) must be anchored as a tamper-evident proof:

```solidity
anchorAuditFor(address actor, bytes32 auditHash)            // relayer-only; separate registry from activities
anchorAuditBatchFor(address actor, bytes32[] auditHashes)   // fail-fast, same batch cap
```

Preimage convention (`hashAuditEvent` in `src/lib/hash.js` — mirror exactly, canonical field order is part of the hash):

```
auditHash = keccak256(utf8(JSON.stringify({
  actor, action, subjectId, reason,
  previousStateHash, newStateHash,   // chain each edit to the record state before/after
  timestamp, nonce                   // nonce from a CSPRNG
})))
```

Requirements:
- **State chaining:** compute `previousStateHash`/`newStateHash` over the canonical serialization of the edited record before and after the change — this is what makes an edit history independently verifiable, not just the fact that "an edit happened."
- **Action codes:** `CARE_PLAN_UPDATED`, `REFERRAL_EDITED`, `CONSENT_WITHDRAWN` — extend by appending, same registry discipline as consent purposes/scopes.
- **`actor` is who performed the action** (staff/provider/system identity's wallet), not the affected patient; the patient appears as `subjectId` inside the preimage only. `AuditAnchored` events filtered by `actor` are the per-actor trail; per-patient views are indexed off-chain from persisted preimages.
- Persist the exact serialized payload with the tx hash (same rule as activity anchors).
- There is **no self-service path** for audit anchoring — it is a platform function; only the relayer key can write it.

### Read API (no role, no gas)

`getActivityCount(user)`, `isActivityAnchored(hash)`, `getAuditCount(actor)`, `isAuditAnchored(hash)`, `getIdentityAnchor(user)`, `getReferrer(user)`, `getRewardBalance(referrer)`, `getReferralCount(referrer)`, `isRegistered(user)`, `getRewardPoolBalance()`, `getTotalAllocated()`, `getMaxBatchSize()`.

**Activity history is event-sourced:** there is no on-chain activity list. Reconstruct per-user history by filtering `ActivityAnchored(user indexed, activityHash indexed, timestamp)` logs — see `src/services/ActivityService.js` for a working reference implementation.

### Hash-preimage conventions

The chain stores only `bytes32` fingerprints; the backend owns the preimages and must be able to re-derive them for verification. Current conventions (reference: `src/lib/hash.js`):

```
activityHash = keccak256(utf8(JSON.stringify({ userId, activityType, points, timestamp, nonce })))
identityHash = keccak256(utf8(JSON.stringify(identityPayload)))
```

Requirements:
- **Canonical serialization.** Key order in the JSON is part of the hash. Fix a canonical field order (or use a canonical-JSON library) and never change it without versioning the scheme.
- **Uniqueness entropy.** Hashes are globally unique on-chain; fold a timestamp plus a nonce from a **CSPRNG** (`crypto.randomBytes`, not `Math.random()`) or a monotonic per-user counter into every activity payload so repeated activities of the same type produce distinct fingerprints.
- **Persist the preimage.** Store the exact serialized payload (or enough to reproduce it byte-for-byte) with the anchor's tx hash, or the proof is unverifiable later.
- **Never hash PII directly without entropy.** A hash of a low-entropy payload (e.g., a phone number) is brute-forceable; identity payloads must include a random commitment component.

---

## 2. Wallet Custody Requirements (do NOT copy the dev harness)

The dev harness derives every user's private key as `sha256(userId + WALLET_SECRET)` and keeps wallets in an in-memory `Map`. Both properties are **prohibited in production**:

1. **Key derivation:** use HKDF-SHA256 (or scrypt/Argon2id) with inputs: master secret **+ per-user random salt** (≥16 bytes, from a CSPRNG, generated at wallet creation). A leaked master secret alone must be insufficient to re-derive any user key without also exfiltrating the salt store. Plain `sha256(userId + globalSecret)` is a single point of compromise for every wallet, past and future.
2. **Persistence:** the `(userId, walletAddress, salt, createdAt, derivationVersion)` record lives in the backend's operational database. Include a `derivationVersion` column from day one so the scheme can be migrated later without ambiguity.
3. **Separation:** store the master secret (secrets manager) and the salt store (database) in different systems with different access paths, so one breach doesn't yield both.
4. **The private key is derived on demand and never persisted** — only the address and salt are stored.

**Target state (flagged, separate workstream):** a non-custodial model (ERC-4337 account abstraction or social recovery) so Medesy never holds a derivable user key at all. The custodial scheme above is the minimum bar for launch, not the end state.

## 3. Secrets Management Requirements

- `RELAYER_PRIVATE_KEY`, the reward-engine key, and `WALLET_SECRET` live in a managed secrets store with **access logging** — options, by hosting situation: the deploy platform's native encrypted config (Render/Railway/Fly/AWS), Infisical (open-source, free tier, self-hostable), or Doppler. File-based `.env` in production does not meet the bar.
- Alerting on unexpected secret reads.
- A rotation story per secret: relayer/reward keys are rotatable cheaply (grant role to new key via the Safe, revoke old); `WALLET_SECRET` is **not** freely rotatable once wallets exist — rotation requires a `derivationVersion` migration. Treat it accordingly (strongest storage, narrowest access).
- These secrets never appear in this contracts repo, in CI logs, or in error messages.

## 4. Relayer Operations

- The relayer wallet pays gas for every anchor/registration. Monitor its ETH balance and alert below a floor sized from observed consumption (Base gas is cheap; the risk is silent depletion, not cost).
- Handle nonce management for concurrent transactions (queue or use a per-tx nonce manager); the contracts impose no ordering requirements.
- Treat `tx.wait()` receipts as the source of truth and persist `(payload, activityHash, txHash, blockNumber)` for every anchor.

## 5. Incident Response (backend half)

The on-chain half (emergency pause, role revocation via the Safe) is in `docs/admin-custody-and-incident-response.md`. The backend runbook must cover:

| Leak | Immediate action | Follow-up |
|---|---|---|
| Relayer key | Ask Safe signers to `revokeRole(RELAYER_ROLE, oldKey)`; optionally `pause()` via pauser key first | Issue new key from secrets manager, `grantRole` to it, resume |
| Reward-engine key | `revokeRole(REWARD_ROLE, oldKey)` via Safe (damage already bounded by pool solvency cap) | New key, re-grant |
| `WALLET_SECRET` | Assess exposure window; keys are only derivable *with* salts — verify salt store integrity | If both leaked: derivation-version migration, re-issue user wallets, re-anchor identities on fresh addresses (on-chain anchors are append-only; the off-chain layer is the source of truth) |
| Salt store | Not sufficient alone; verify master secret integrity | Rotate salts opportunistically via derivation-version migration |

## 6. ConsentSystem Integration — the Context Engine's Gate

Every context hand-off to a participant (doctor, pharmacy, lab, …) must be gated:

```
before releasing context:
    active = ConsentSystem.isConsentActive(userWallet, recipientWallet, purposeCode, requestedScopes)
    if (!active) → do not release; prompt the user for consent instead
```

`isConsentActive` is a free view call: true iff the user has an unwithdrawn, unexpired consent to that recipient for that purpose covering **every** requested scope flag (subset semantics — request only the scopes about to be shared, not the full grant).

### Write API (relayer key)

```solidity
grantConsentFor(address user, address recipient, bytes32 purpose, uint256 dataScopes, uint64 expiresAt) returns (uint256 consentId)
withdrawConsentFor(address user, uint256 consentId)   // reverts NotConsentOwner unless user owns it
```

Semantics the backend must handle:
- **One active consent per (user, recipient, purpose).** Granting while one is active reverts `ConsentAlreadyActive` — to change scopes, withdraw first, then re-grant (two transactions, unambiguous audit trail).
- **Re-grant after withdrawal/expiry is normal** and produces a new `consentId` — persist the latest id per triple; never assume ids are stable across re-grants.
- **Expired consents cannot be withdrawn** (`ConsentNotActive`) — they are already inactive; just re-grant when the user consents again.
- **Withdrawal works even while the contract is paused.** A pause halts new grants only — never block a user's withdrawal request in the backend because on-chain writes are "paused."
- `expiresAt` is unix seconds; 0 = active until withdrawn; a past value reverts `InvalidInput`.

### Purpose & scope registry (canonical, shared)

The contract treats `purpose` (bytes32) and `dataScopes` (uint256 bitmask) as opaque. The canonical registry lives in `src/lib/consent.js` and must be mirrored exactly:

| Purpose code | Value |
|---|---|
| `CONSULTATION`, `REFERRAL`, `PHARMACY_FULFILMENT`, `LAB_PROCESSING`, `CARE_COORDINATION` | `keccak256(utf8(name))` (`ethers.id(name)`) |

| Scope flag | Bit |
|---|---|
| `MEDICAL_HISTORY` | `1 << 0` |
| `LAB_RESULTS` | `1 << 1` |
| `PRESCRIPTIONS` | `1 << 2` |
| `RECOVERY_UPDATES` | `1 << 3` |
| `BEHAVIOURAL_CONTEXT` | `1 << 4` |
| `LIFE_CONTEXT` | `1 << 5` |

**Extend by appending; never renumber an existing flag** — anchored consents reference these values forever. Additions must land in `src/lib/consent.js` and this table in the same change.

### Audit trail / dashboards

`ConsentGranted(consentId indexed, user indexed, recipient indexed, purpose, dataScopes, expiresAt)` and `ConsentWithdrawn(consentId indexed, user indexed, recipient indexed, purpose)` are the complete history. Filter by `user` for the user's trust dashboard ("who can see what"), by `recipient` for a provider's access audit, and join grant↔withdraw on `consentId`. Reference implementation: `src/services/ConsentService.js`.

## 7. CarePointsLedger Integration — Care Points & Provider Incentives

A pure points ledger: points are earned and redeemed (spent on services), never withdrawn as tokens. Referral **token commissions** stay in `ReferralSystem`.

### Write API

```solidity
// Reward-engine key (REWARD_ROLE) — calculate off-chain, settle here
earnPoints(address account, uint256 amount, bytes32 reason)
batchEarnPoints(address[] accounts, uint256[] amounts, bytes32[] reasons)   // fail-fast, ≤ getMaxBatchSize()

// Relayer key (RELAYER_ROLE) — user-initiated redemption, relayed
redeemPointsFor(address account, uint256 amount, bytes32 reason)           // reverts InsufficientPoints on overdraw
```

Semantics the backend must handle:
- **Append-only, no clawback.** There is no on-chain path to reduce a balance except redemption. A mistaken or fraudulent credit is remediated off-chain (stop future earning; ignore the points in service pricing) — do not design flows assuming an admin deduction exists.
- **Pause freezes redemption too** (unlike `claimRewards`). If the reward key is compromised, the containment sequence is: pauser pauses the ledger → Safe revokes `REWARD_ROLE` → audit `PointsEarned` events for the compromise window → re-key → unpause. Never treat a paused ledger as an error state to retry through.
- **Redemption must be user-initiated.** `redeemPointsFor` is a relayed user decision (points buy a service the user chose) — the backend must hold evidence of that authorization (and anchor it via §1a if it's a significant action).
- Balances never go negative; the invariant `getPointsBalance == getTotalEarned − getTotalRedeemed` always holds per account.

### Reason registry (canonical, shared — mirror `src/lib/points.js` exactly)

| Earn reasons (users) | Earn reasons (providers) | Redeem reasons |
|---|---|---|
| `MEDICATION_ADHERENCE` | `PROVIDER_REFERRAL` | `CONSULTATION_DISCOUNT` |
| `FOLLOW_UP_COMPLETED` | `COMMUNITY_ONBOARDING` | `PHARMACY_DISCOUNT` |
| `PREVENTIVE_SCREENING` | `PARTNER_RECRUITMENT` | `LAB_DISCOUNT` |
| `DAILY_CARE_PARTICIPATION` | `CARE_COORDINATION` | `SERVICE_PAYMENT` |
| `CARE_PLAN_COMPLETED` | | |

All codes are `keccak256(utf8(name))` (`ethers.id(name)`). **Extend by appending; never repurpose a code** — ledger events reference them forever. Additions land in `src/lib/points.js` and this table in the same change.

### Ledger views & dashboards

`getPointsBalance` / `getTotalEarned` / `getTotalRedeemed` are the docs' "Current Balance / Points Earned / Points Redeemed". `PointsEarned`/`PointsRedeemed` events (indexed `account` and `reason`, plus `newBalance`) reconstruct the full transaction history and segment incentive streams without state reads. Reference implementation: `src/services/PointsService.js`.

## 8. Checklist Before First Production Write

- [ ] Relayer + reward keys generated inside the secrets manager, never exported to a laptop/repo.
- [ ] Roles granted by the Safe: `RELAYER_ROLE` → relayer key (all four contracts), `REWARD_ROLE` → reward key (ReferralSystem + CarePointsLedger).
- [ ] Every context hand-off path in the Context Engine gates on `isConsentActive` (§6) — no release without an active covering consent.
- [ ] Every operational edit path (care plans, referrals, consent withdrawals) anchors an audit hash per §1a, with state chaining implemented and preimages persisted.
- [ ] Points flows respect §7: no clawback assumptions, user-authorized redemptions only, pause treated as containment (not a retry condition).
- [ ] Wallet table with salts + `derivationVersion` in the operational DB; HKDF derivation implemented and unit-tested.
- [ ] Canonical hash serialization implemented and round-trip-tested against anchored testnet fixtures.
- [ ] Relayer gas monitoring + alerting live.
- [ ] Incident runbook reviewed by both backend and blockchain owners.
