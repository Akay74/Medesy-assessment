# Medesy Trust Architecture

## Blockchain as Healthcare Trust Infrastructure

## Purpose

The purpose of blockchain within Medesy is not cryptocurrency.

The purpose is not storing medical records.

The purpose is not decentralization for its own sake.

The purpose is to create a shared, verifiable source of truth across the healthcare ecosystem.

Today healthcare operates on trust.

Medesy aims to make healthcare operate on verification.

Instead of saying:

> Trust us.

We say:

> Verify everything.

## Core Principle

Every meaningful healthcare interaction generates a verifiable event.

Every verifiable event creates an immutable proof.

Every proof becomes part of a transparent trust layer.

The blockchain becomes the shared ledger that allows users, providers, Medesy, partners, and eventually regulators to verify important healthcare activities.

## Architecture Overview

The architecture consists of three layers.

### Layer 1: Healthcare Data Layer (Private)

**Contains:**

- Patient records
- Medical history
- Consultation notes
- Lab reports
- Prescriptions
- Clinical information
- Personal identifiers

**Stored:**

- Off-chain
- Encrypted
- Private

Never written to blockchain.

### Layer 2: Operational Layer

**Contains:**

- Consultations
- Referrals
- Rewards
- Care plans
- Provider actions
- User actions
- Consent workflows

This is where business logic runs.

### Layer 3: Trust Layer (Blockchain)

**Contains only:**

- Proofs
- Event hashes
- Timestamps
- Signatures
- Transaction receipts
- Consent receipts
- Reward records
- Audit trails

No sensitive healthcare information is stored.

Only proof that an action occurred.

---

## Different Trust Layer Functions (Blockchain)

### Trust Function 1 — User Verification Layer

**Problem**

Users are sharing highly sensitive information.

Examples:

- Health conditions
- Medications
- Lab results
- Family history
- Symptoms

The system cannot simply ask users to trust Medesy.

Users need visibility into how information moves.

**Solution**

Every permission and data-sharing action becomes a blockchain event.

**Example Event**

```
EVENT:        CONSENT_GRANTED
User:         User_ID_4532
Recipient:    Provider_938
Purpose:      Consultation
Data Scope:   Medical History
Timestamp:    2026-08-14 12:31
Status:       Approved
```

Blockchain stores:

- Hash
- Timestamp
- Consent ID
- Recipient ID
- Purpose

Blockchain does **NOT** store:

- Medical history
- Patient identity
- Medical records

**User Trust Dashboard**

User can verify:

| Field | Value |
| --- | --- |
| What was accessed | Medical History |
| Who accessed it | Dr. Ade |
| Why | Consultation |
| When | 12:31 PM |
| Status | Approved |

This creates transparency.

### Trust Function 2 — Provider Trust Layer

This is arguably more important in Africa.

**Problem**

Providers rarely trust each other.

Common issues:

- Referral disputes
- Commission disputes
- Care handoff disputes
- Attribution disputes

Most relationships are informal.

Most interactions happen offline.

Most records exist in isolation.

**Solution**

Every provider-to-provider interaction becomes a verifiable event.

**Referral Event**

```
EVENT:      REFERRAL_CREATED
From:       Provider A
To:         Provider B
Patient:    Patient ID
Reason:     Cardiology Referral
Timestamp:  14:03
```

**Referral Accepted**

```
EVENT:      REFERRAL_ACCEPTED
Provider:   Provider B
Timestamp:  14:32
```

**Referral Completed**

```
EVENT:      REFERRAL_COMPLETED
Provider:   Provider B
Outcome:    Consultation Completed
Timestamp:  16:11
```

**Referral Reward**

```
EVENT:      REFERRAL_COMMISSION_PAID
Amount:     ₦2,500
Status:     Paid
```

Now nobody needs to trust anybody.

The system provides proof.

### Trust Function 3 — Medesy Reward Infrastructure

This is where blockchain becomes economic infrastructure.

**Care Points**

Users earn points for:

- Medication adherence
- Follow-up completion
- Preventive screenings
- Daily care participation
- Care plan completion

**Event Example**

```
EVENT:      CARE_GOAL_COMPLETED
Goal:       Medication Adherence
Duration:   30 Days
Points:     500
```

**Reward Ledger**

Blockchain stores:

- Points Earned
- Points Redeemed
- Current Balance
- Transaction History

This makes rewards:

- Transparent
- Auditable
- Non-manipulable

**Provider Growth Incentives**

Providers can also earn.

Examples:

- Referrals
- Community onboarding
- Partner recruitment
- Successful care coordination

**Event Example**

```
EVENT:      PROVIDER_REWARD
Provider:   Clinic 52
Reason:     Provider Referral
Reward:     1000 Points
```

Every reward is verifiable.

### Trust Function 4 — Medesy Internal Audit Layer

This is often overlooked.

Blockchain should not only create trust externally.

It should create trust internally.

Every important operational action creates a proof.

Examples:

**Care Plan Updated**

- Who updated it
- When
- Why

**Referral Edited**

- Who edited it
- Timestamp
- Previous state hash
- New state hash

**Consent Withdrawn**

- Who
- When
- Reason

This gives Medesy a complete audit trail.

### Trust Function 5 — Regulatory Verification Layer

*Future Phase*

Governments increasingly care about:

- Data protection
- Consent
- Auditability
- Healthcare compliance

Instead of saying:

> We comply.

Medesy can prove compliance.

**Example**

| Action | Status |
| --- | --- |
| Consent Collected | VERIFIED |
| Consent Withdrawn | VERIFIED |
| Data Shared With Authorization | VERIFIED |

This becomes extremely important as Medesy expands across countries.

---

## Smart Contracts Required

**Contract 1 — Consent Contract**

Purpose — Track:

- Consent creation
- Consent updates
- Consent withdrawal

**Contract 2 — Referral Contract**

Purpose — Track:

- Referral creation
- Acceptance
- Completion
- Attribution

**Contract 3 — Rewards Contract**

Purpose — Track:

- Care Points
- Provider rewards
- Redemption

**Contract 4 — Provider Relationship Contract**

Purpose — Track:

- Provider partnerships
- Care handoffs
- Shared care journeys

**Contract 5 — Audit Contract**

Purpose — Store hashes of important healthcare events.

---

## What Goes On-Chain

Examples:

- Consent Created
- Consent Updated
- Consent Withdrawn
- Referral Created
- Referral Accepted
- Referral Completed
- Reward Issued
- Reward Redeemed
- Provider Paid
- Care Goal Completed
- Audit Events
- Transaction Receipts

## What Never Goes On-Chain

- Medical Records
- Lab Results
- Prescriptions
- Consultation Notes
- Patient Names
- Phone Numbers
- Addresses
- Medical Images
- Clinical Reports

---

## Final Objective

The blockchain layer should eventually become Medesy's **Trust Operating System**.

**For users:**
Verify how your information is used.

**For providers:**
Verify every relationship and payment.

**For Medesy:**
Verify incentives and activity.

**For regulators:**
Verify compliance.

**For the healthcare ecosystem:**
Verify participation without needing blind trust.

The blockchain is not the product.

The blockchain is the infrastructure that makes trust scalable across the healthcare ecosystem.
