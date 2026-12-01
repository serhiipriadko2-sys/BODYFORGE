# ADR BF-102 — writer-version barrier for isolated cutover storage

Date: 2026-12-01
Status: implemented as isolated module; activation and recovery integration not authorized or verified.

## Context

The independent recovery anchor can preserve evidence after target/retirement loss, but an anchor is not itself a barrier to a historical binary that opens the existing V3 target explicitly with IndexedDB version 1. A version-one writer must be excluded before a later checkpoint can become an authoritative recovery candidate. The existing partition engine opens the V3 namespace with version 1, refuses other layouts, and closes on versionchange. A database-version transition can leverage this observed contract without changing wallet records.

## Decision

Introduce profileWriterVersionFence.ts as a standalone, explicit two-step plan/apply primitive. Scope is the existing local-only CUTOVER_DATABASE name and matching loopback origin. Plan requires an inspected canonical checkpoint, exact logical snapshot, revision and complete physical observation. The in-memory plan is bound to the issuing factory and runtime. Apply consumes it once and opens version 2. Inside the exclusive versionchange transaction, synchronously compare the complete bounded physical state against the plan; abort on mismatch, missing target, unsupported layout, cancellation or late blocked upgrade. Do not write, remove or recreate any wallet records. Acknowledge only after the open succeeds and independent readback verifies the version, exact physical state and decoded logical checkpoint. Inspection never commits an upgrade.

The version increment is intentionally incompatible with existing clients requesting version 1. It is not a new storage encoding. There is no production entry point, automatic version increment, restore or gameplay on version 2 in this batch.

## Alternatives

- A marker or localStorage flag alone: old code may ignore it or observe stale bytes.
- A new database name alone: an existing client may continue writing the old namespace.
- Modify or delete old rows: needlessly risks progress loss and cannot substitute for explicit authority coordination.
- Timeout followed by retry of the same plan: unsafe after an uncertain commit; require fresh observation instead.

## Consequences and limits

A verified version increment excludes the observed version-one adapter while that database survives. A held connection can block the transition; late upgrade is aborted rather than silently proceeding after refusal. Version cannot be downgraded by ordinary opens. Read-only inspection using a requested version can cause versionchange notification before abort; it does not commit a version change. No claim is made against arbitrary direct storage modification, clients opening without a fixed version, old localStorage-only writers, entire-origin loss, OS/power-loss durability, or cross-device authority. A hash proves integrity of the inspected file, not its authorship or latest-state status. The barrier alone cannot authorize recovery.

## Verification

Permanent unit and browser regression: src/lib/profileWriterVersionFence.test.ts and qa/writer-version-fence-e2e.mjs. Use only a newly owned synthetic Chrome profile, isolated loopback Vite server and actual IndexedDB. Require exact physical preservation, stale revision and same-revision drift refusal, no creation after loss, blocked late transition abort, real upgrade abort, one winner, old adapter refusal, and cleanup. Full source/build/regression evidence is recorded separately in RECEIPT.md after verification.

## Rollback trigger

Any scope drift, missing-target creation, acknowledged stale plan, record mutation, delayed unapproved upgrade, or old adapter write after a claimed verified fence stops integration. Source rollback is removal of only the new files if their exact hashes still match and rollback is explicitly selected. Never downgrade/delete a user's database as rollback. No actual user database transition is authorized by this ADR.

## DELTA

Adds an isolated database-level barrier primitive, not a complete restore coordinator. Next acceptance requires an independently verified version-two read/write coordinator, durable anchor revocation before every possible cooperating mutation, safe generation reservation and explicit recovery activation/readback with fault-injection coverage. BF-102 remains open.
