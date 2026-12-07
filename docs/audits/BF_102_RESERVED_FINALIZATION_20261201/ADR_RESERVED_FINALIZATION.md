# ADR BF-102 - Finalize the reserved recovery lineage without admitting gameplay

Date: 2026-12-01
Status: locally implemented; final acceptance is recorded in RECEIPT.md. Production routing remains excluded.

## Context

The recovery stage creates a version-two target at the reserved generation's revision zero. Binding preparation then commits only its generation-specific metadata and advances to revision one. The independent version-two anchor remains reserved. Neither of those states can authorize gameplay. A reservation must not be reusable to recreate an already finalized target.

The legacy retirement marker and original core are separate from the transactional wallet and anchor. Their observations cannot form one atomic transaction across IndexedDB and localStorage.

## Decision

Add an explicit local-only finalization/resume operation. It accepts a canonical old checkpoint, its exact binding, the actual origin's IDBFactory, and an existing protected reserved anchor or exact finalized receipt. It never creates or upgrades a target.

The deterministic classifier requires the exact prepared logical target, including its new generation-specific retirement metadata. The canonical finalized anchor record contains the exact consumed reservation, new retirement binding, exact target revision, and SHA-256 of the canonical target snapshot. It is not a new checkpoint seal. Its parser verifies the original and new retirement lineage, including the cutover identity and original source/core digests. The generic public seal/revoke/reserve transition rejects any transition to or from finalized. The coordinator alone issues a private single-use factory-bound version-two CAS plan.

Use the existing profile then exclusive durable-journal lock order. Observe worker inventory, both protected stores, exact target physical rows, exact anchor, the live retirement marker, and the original legacy core twice. Refuse missing/foreign marker, core drift, unexpected workers or mismatched target. The only possible localStorage write replaces the exact old retirement marker with the exact derived new marker; never clear or roll back the marker. Verify again after the move and before the strict anchor CAS. After commit, read back the exact finalized receipt, target, legacy core and inventory. Explicit resume accepts the exact old-reservation/new-marker pair without rewriting the marker. Once finalized, a retry verifies only the exact receipt and target; it never repairs a regressed marker or recreates a missing target.

Finalized is deliberately a terminal non-gameplay state in this batch: protected gameplay read, mutation and seal paths refuse it. A new-binding diagnostic read/export remains possible. Production admission and a new exact protected checkpoint/activation contract are separate prerequisites. No owner migration or automatic activation.

## Alternatives

- Overwrite the anchor with an ordinary seal: would falsely imply a new file is authoritative and lose the consumed reservation's exact identity.
- Retain a reserved state after finalization: would allow a later resume to recreate the target from an already consumed old file.
- Switch the marker and blindly roll it back if the next transaction fails: may reopen a historical route or overwrite an unknown concurrent value.
- Grant gameplay from a successful anchor CAS alone: would outrun live origin, worker and legacy-core admission.
- Use only a revision number: same-revision byte drift could be accepted.

## Consequences

The marker can move while the reservation remains durable if the subsequent anchor transaction fails. This is intentionally blocked and recoverable by explicit exact resume. A successful finalization does not grant writes. A missing target after finalization remains missing. A finalized record is neither a backup nor authorization to reconstruct the wallet. The separate stores and cooperating locks do not prove cross-store atomicity, eliminate historical clients ignoring locks, or provide OS/power-loss persistence. Legacy core checks are point-in-time observations and cannot establish freshness against arbitrary stale renderers. The earlier legacy-only counterexample is still a release blocker.

## Verification

Permanent unit and browser regression: src/lib/profileReservedRecoveryFinalization.test.ts and qa/reserved-finalization-e2e.mjs. The latter uses actual IndexedDB, localStorage and Web Locks in disposable same-origin Chrome profiles, with synthetic paid history and parked preparation. Require refusal of staged/foreign/stale/conflicting state, worker inventory failure and legacy core drift; marker write fault, real anchor transaction abort after marker move, one concurrent finalization and exact retry, no wallet or legacy-core mutation, no old or new gameplay, no stale-file seal, and no reconstruction after finalization. Full tests, build, browser regressions and source/artifact freezes are recorded separately.

## Rollback

A partial marker or anchor transition must never be repaired by blind rollback, deletion or database downgrade. If source rollback is explicitly selected, restore only the two exact verified preimages and remove only the three exact new source/QA files after checking their hashes. No actual player database transitions are authorized.

## DELTA

Adds durable generation-specific finalization evidence and crash-resumable marker/anchor reconciliation without gameplay admission. Next: explicit protected admission of the finalized generation with live marker, worker and legacy-core fences and a current checkpoint policy; actual route/UI and device acceptance remain open. BF-102 and the overall release remain OPEN.
