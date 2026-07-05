# Admin Custody & On-Chain Incident Response

**Owner:** Akay (blockchain/trust layer).
**Rule this document enforces:** `DEFAULT_ADMIN_ROLE` on any non-testnet deployment is held by a **Gnosis Safe multisig — never a single EOA.** The contracts need no changes for this: OpenZeppelin `AccessControl` only checks `msg.sender`, and a Safe is a contract with an address. Passing the Safe's address as `initialAdmin` at deployment is the entire integration.

---

## 1. Safe Setup (manual step — requires the signers' own wallets)

One Safe per network, created at [app.safe.global](https://app.safe.global) (Base and Base Sepolia are natively supported):

| Network | Safe address | Threshold |
|---|---|---|
| Base Sepolia (staging) | _TBD — create before first staging deploy_ | 2-of-3 |
| Base Mainnet (production) | _TBD — create before mainnet deploy_ | 2-of-3 |

### Signer registry (fill in before Safe creation)

| # | Name / role | Signer address | Key storage |
|---|---|---|---|
| 1 | Akay (blockchain) | _TBD_ | Hardware wallet recommended |
| 2 | _TBD (e.g., Seyi — backend)_ | _TBD_ | Hardware wallet recommended |
| 3 | _TBD (founder / ops)_ | _TBD_ | Hardware wallet recommended |

Rules:
- Each signer controls their **own** key; no signer's key is stored in any Medesy system, repo, or secrets manager.
- Signer keys are used for **nothing else** — not deployment, not relaying, not personal funds.
- Threshold 2-of-3: no single compromised signer can act; no single lost key bricks admin (the remaining 2 can swap the lost signer out via a Safe owner-change transaction).
- Revisit the signer set whenever someone leaves the team — removing a signer is itself a 2-of-3 Safe transaction; do it *before* offboarding completes.

### Optional hardening (recommended for mainnet, decide before launch)
A timelock module in front of the Safe gives a public review window before admin transactions execute. Given this suite's admin surface is small (role grants/revokes, `setMaxBatchSize`), this is optional — but note that **role grants are the whole attack surface**: an admin who can grant `REWARD_ROLE`/`RELAYER_ROLE` controls reward allocation and anchoring attribution, so a review delay on grants has real value.

---

## 2. Key & Role Assignment Matrix

Deliberately, not every role goes behind the multisig — the fast/automated keys are the ones with bounded damage:

| Role | Holder | Why |
|---|---|---|
| `DEFAULT_ADMIN_ROLE` (both contracts) | **Safe (2-of-3)** | Rare, unbounded-blast-radius actions (role grants); signature delay is a feature |
| `RELAYER_ROLE` (both contracts) | Backend hot key | Fires on every user activity — cannot wait for human signatures; damage bounded to false anchors/registrations, remediable off-chain |
| `REWARD_ROLE` (ReferralSystem) | Backend hot key (separate from relayer) | Automated allocation; solvency cap bounds damage to the funded pool |
| `PAUSER_ROLE` (both contracts) | Dedicated ops EOA (may be a signer's separate key) | Emergency brake — speed matters more than consensus; worst case is halting writes (claims stay open by design) |
| `VERIFIED_ROLE` | Granted case-by-case by the Safe | Self-service allowlist for vetted addresses |
| Deployer (`DEPLOYER_PRIVATE_KEY`) | Disposable EOA, this repo | Signs deployments only; holds **no role** after deploy (constructor grants roles to the addresses above, not to the deployer) |

## 3. Deployment Procedure (per network)

1. Create the network's Safe (§1) and record its address above.
2. Generate/identify the relayer, reward, and pauser addresses (keys live in the main backend's secrets manager — see `docs/backend-integration-spec.md`; this repo only ever sees the *addresses*).
3. Fund the deployer EOA with gas; deploy with `initialAdmin = Safe address`:
   - `MedesyActivityTracker(safe, relayerAddr, pauserAddr)`
   - `ReferralSystem(safe, rewarderAddr, relayerAddr, rewardToken)`
4. Verify source on Basescan.
5. **Verify custody on-chain** before announcing the deployment:
   ```
   hasRole(DEFAULT_ADMIN_ROLE, safeAddress) == true
   hasRole(DEFAULT_ADMIN_ROLE, deployerEOA) == false   // deployer was never granted anything
   ```
6. Defund the deployer EOA; it is disposable.

(Deploy-script enforcement of "admin must be a contract address" is part of the Phase 4 hardening.)

## 4. On-Chain Incident Runbook

All role changes execute through the Safe (2 signatures). The pauser acts alone.

### Scenario: relayer key compromised
1. **Contain (minutes, pauser acting alone):** `pause()` on both contracts. Anchoring/registration/allocation halt; `claimRewards` stays open — no user funds are ever trapped by a pause.
2. **Revoke (Safe, 2-of-3):** `revokeRole(RELAYER_ROLE, compromisedKey)` on both contracts.
3. **Re-key:** backend issues a new relayer key from its secrets manager; Safe grants `RELAYER_ROLE` to it.
4. **Resume:** `unpause()`. Audit the compromise window via `ActivityAnchored`/`ReferralRegistered` event logs — false anchors cannot be deleted (append-only by design) but are remediated off-chain, where the source of truth lives.

### Scenario: reward-engine key compromised
Damage is pre-bounded: the solvency cap means the attacker can at most allocate the *already-funded* pool to addresses of their choosing. `pause()` stops further allocation; Safe revokes `REWARD_ROLE`; audit `RewardsAllocated` events; unclaimed fraudulent allocations remain claimable (by design there is no clawback) — so also assess whether pausing *deposits* of new funds is needed while reconciling.

### Scenario: pauser key compromised
Worst case: attacker pauses (annoyance) or unpauses during another incident. Safe revokes `PAUSER_ROLE`, grants to a new ops key. No funds at risk.

### Scenario: a Safe signer key is compromised or lost
The remaining 2 signers execute a Safe owner-swap (remove old signer, add replacement). Threshold is unaffected during the swap. This is why signer count is 3, not 2.

### Scenario: Safe itself compromised (2 of 3 signers)
This is the catastrophic case with no on-chain remedy — the contracts are non-upgradeable and the admin can re-assign every role. Prevention is the only defense: independent key storage per signer (hardware wallets, different physical locations), no shared custody, and the optional timelock (§1) as a public tripwire. Recovery = deploying fresh contracts and migrating off-chain pointers, accepting loss of on-chain history continuity (event logs of the old deployment remain publicly readable forever).

### What can — and cannot — be done in any incident

| Available | Deliberately impossible |
|---|---|
| Pause writes (`pause`) | Deleting/rewriting anchored hashes |
| Revoke/grant any role (Safe) | Reassigning a user's referrer |
| Lower batch size | Resetting an identity anchor |
| Fund the reward pool | Clawing back allocated rewards |
| | Blocking `claimRewards` (exempt from pause) |

The right column is the product's tamper-resistance guarantee — an "admin fix" for those records would defeat the reason the chain is there. Mistaken or fraudulent anchors are remediated **off-chain** (the off-chain layer is the source of truth; e.g., re-issue the user a fresh address).
