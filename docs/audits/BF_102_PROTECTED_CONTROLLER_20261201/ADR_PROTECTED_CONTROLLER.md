# ADR BF-102 - Protected gameplay admission and controller port

Date: 2026-12-01
Status: implemented locally; synthetic controller acceptance passed. Production routing and restoration remain excluded.

## Context

The protected version-two writer and checkpoint coordinator deliberately permit read-only inspection when recovery authority is missing. Reusing that inspection result as gameplay readiness would misrepresent the ability to prepare or settle a workout. Bound-workout functions and the transactional controller also unnecessarily required the full ExperimentalProfileStore interface, which contains initialization capabilities.

## Decision

Introduce ProfileTransactionPort as the narrow read/transact/databaseName/allowFreshRecovery capability, with no initialization method. The bound-workout functions, transactional controller and its React adapter depend only on this port.

The protected writer issues a separate frozen gameplay port, registered against the exact inspection-store instance in a private WeakMap. The transactional controller resolves this port at construction; ordinary stores retain their existing behavior. The protected gameplay read observes the version-two wallet and corresponding version-two anchor under PROFILE_WRITE_LOCK. Refuse missing, corrupt, reserved, wrong-lineage, future-revision or stale sealed anchors. An older revoked anchor is admissible under the existing protected mutation protocol. Refuse an absent wallet without creating storage. Read-only evidence inspection remains a distinct capability.

All protected writes still use the existing coordinator and its revoke-before-write CAS. Neither the controller nor the session helpers acquire an outer lock around transact; this avoids nested acquisition of the same exclusive Web Lock. Readback follows each completed operation. The controller cannot initialize, seal or restore a wallet through its gameplay port.

## Alternatives

- Reuse the inspection reader directly: would incorrectly show readiness when mutations must be refused.
- Add an unchecked flag at UI level: would not guard hydration, immutable completion append, retry or other controller paths.
- Wrap every controller call in an additional profile lock: could self-deadlock with the existing protected writer.
- Expose the full experimental storage interface to gameplay: unnecessarily exposes initialization.

## Verification

Permanent unit and actual browser tests: profileProtectedController.test.ts and qa/protected-controller-e2e.mjs. Three disposable same-origin Chrome tabs exercise the real controller, IndexedDB and Web Locks. Require exact narrow capability, version-one and missing-anchor denial, explicit admission after sealing, one winning same-revision preparation, exact ticket parking, actual settlement abort, preserved durable result, independent reload settlement and single payout, original controller receipt resolution, replay refusal, stale sealed/reserved/corrupt/missing-anchor denial, no implicit target creation, no forbidden legacy/camera/worker access, and no held or queued profile lock after settlement. No owner data used.

Reference: W3C Web Locks API (https://www.w3.org/TR/web-locks/) lock lifetime and exclusive coordination; Indexed Database API 3.0 (https://www.w3.org/TR/IndexedDB-3/) transaction scope and durability. These specifications support the cooperating same-origin design; they do not prove cross-database atomicity or real-world data persistence.

## Consequences and boundaries

This is an isolated source-level controller integration, not production admission. The current main and cutover routes still block independent recovery anchor presence. The gameplay port observes the supplied binding, not the live retirement marker or service-worker inventory. An external same-origin writer that bypasses the cooperating protocol is not covered. The new port is not a security boundary against arbitrary JS in the origin. Failure preserves evidence and blocks readiness; it does not claim that a read-only observation remains valid forever.

Protected restore reservation, generation-specific activation and crash/resume, live origin/worker/retirement admission, UI activation, native device verification and stale legacy-only binaries remain open. No automatic owner migration, database downgrade, deletion, commit/push or deployment is authorized.

## Rollback trigger

Any unadmitted ready view, implicit storage creation, overwritten immutable preparation or result, duplicate payment, nested-lock timeout, or unexpected regression stops integration. Source rollback restores only the five exact saved preimages and removes only the two exact new tests, after hash verification and explicit rollback selection. Never delete or downgrade a player database.

## DELTA

Adds protected controller and bound-workout capability integration, with guarded gameplay reads and actual end-to-end controller evidence. BF-102 remains open.
