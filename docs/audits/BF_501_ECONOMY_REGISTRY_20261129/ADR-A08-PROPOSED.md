# ADR A08 — Versioned economy and optional campaign boundary

Date: 2026-11-29. Status: PROPOSED; owner acceptance pending.
Scope: BF-501 / BF-502. This is not a change to Iskra canon or permission to activate a new balance.

## Context

The master roadmap, sections 5.1–5.3, preserves the existing reward contract, requires reproducible synthetic balance analysis, and places optional campaign content behind an explicit decision. Existing profiles include both legacy broad muscle levels and regional V1 progression. Historical receipts may be incomplete or opaque; current prices must never be used to reconstruct historical payments.

## Proposed decision

- Use the frozen ECONOMY_V1 registry for existing training targets, base reward amounts, daily claims, tower first-clear reward and thresholds, XP level threshold, legacy upgrade cost and outfit price. Keep the existing exported names and actual transition/storage authority. Regional prices and caps remain owned by muscleZones.ts.
- Keep objective definitions as immutable, versioned descriptions. They confer no entitlement and do not replace eligibility checks, session identity, journal coordination, profile locks, or read-back.
- Preserve the exact V1 profile, reward identity, receipt, ghost, storage and import contracts. No migration, automatic payout, new mission, new currency, new workout goal or change to prices.
- Compare a separately supplied candidate balance only inside the synthetic simulator. No application import, activation API, persistent player record, telemetry, webcam, or network. A candidate is not an accepted policy.
- Before a later campaign or balance activation: explicit owner acceptance of the proposed policy, versioned requirements and grant IDs, compatibility and migration design, feature gate, verified reward/storage transitions, privacy/UX review and separately scoped QA. Rest, absence and declined optional activities must not reduce existing progress. No steps or permission-based financial rewards.

## Alternatives

1. Keep all constants scattered: minimal churn but increases inconsistency risk.
2. Activate a generic campaign/reward engine immediately: rejected, because historical compatibility, award authority and product validation are not established.
3. Isolate an immutable current registry and a synthetic model (selected engineering direction for review): permits testing and paired comparisons without changing the saved economy.

## Consequences and costs

Eight code/QA files in the scoped BF-501 batch; regional implementation and historical receipt module are not rewritten. Additional tests and a reproducible offline CLI incur maintenance cost. The independent model intentionally represents completed synthetic domain events, not camera validation, storage locking, physical exercise guidance, or player motivation. Tower replay is a domain stress sequence, not a claim that the UI permits replay of a finished tower. Time-to-first-purchase is zero-based simulated day of the first acquisition/upgrade, not elapsed play time. Unavailable outfit share counts unowned outfits that cannot be purchased with remaining coins at the simulation horizon. Samples are paired across progression kinds and balance alternatives; the generator's fixed assumptions are not measured engagement probabilities.

## Tests / acceptance

- Fixed numerical baseline assertions; all registry objects and nested requirements frozen.
- Comparison against actual domain transitions after each event and serialize/parse, using all six scenarios, both progression kinds, and four seeds per stratum.
- Duplicate claims/session identity, last-60 history fence, insufficient funds, exact price, equipment reuse, tower first clear and replay, 30 absent days and clock rollback.
- Same seed produces same study, no ambient randomness or storage calls, candidate cannot overwrite baseline. Paired income and exercise counts agree for the two progression kinds.
- Full application verification and exact build/source read-back are reported separately in the engineering receipt. No field or commercial-readiness claim follows from simulation alone.

## Scope / rollback

Restore only the three modified preimages when their current hashes still match this batch; remove only the five new files with matching hashes. Preserve all unrelated changes, player profiles, and previous build artifacts. No reset, staging, commit, push, deployment, APK or changes to canonical files.

## Owner decision

Pending. No changed reward values, new balance, campaign activation, or migration approved by this document.

Delta: explicit registry and isolated simulation contract.
Trace: roadmap 5.1–5.3, baseline fixtures and BF-501 engineering receipt.
Confidence: limited to verified local scope and synthetic inputs.
Revisit: failed compatibility/integrity gate, changed rules or owner-approved campaign/balance design.
