# ADR BF-102 - Protected version-two wallet writer

Date: 2026-12-01
Status: implemented local; synthetic acceptance verified; production routing and restoration remain excluded.

## Context

The preceding writer-version fence excludes the observed version-one packed adapter while the version-two wallet database survives. A checkpoint anchor by itself is not a write barrier. Historical anchor clients open version one and can carry already-issued seal/revoke/reserve plans. A protected wallet writer must not rely on an anchor those clients can still modify.

## Decision

Reuse the existing partition and packed storage engines at explicit database version two for the existing cutover namespace. Refuse creation and implicit upgrade from this path. Keep the physical backing private, with a runtime brand bound to the issuing factory, and expose only a frozen read/transact/seal interface. Fresh reset is explicitly disabled.

Reuse the independent anchor database at version two. Its initial exact sealed record and object store are created in a single upgrade transaction. A surviving version-one database is not implicitly upgraded, deleted or accepted as authority. An empty or corrupt existing version-two anchor is not treated as absent. The historical version-one API remains unchanged for existing callers.

All participating seal and wallet mutation requests share PROFILE_WRITE_LOCK. A write reads the exact bound active wallet and expected revision, verifies the corresponding anchor, and revokes an existing sealed anchor using strict CAS. Independently read back the revoked record before invoking any speculative wallet callback. If it is already revoked, verify its lineage and sequence. A revoked checkpoint is never reinstated after a rejected, no-op, aborted or unknown wallet mutation. The wallet engine still compares the revision and exact physical observation inside its own strict transaction. An exact seal retry is independently verified without rewriting it. A different file cannot replace an existing seal; a revoked seal can be replaced only at a strictly later revision. Refuse an empty wallet both on read and before draft commit.

The common wallet/journal operation signatures now require only their actual write capability, not a seed capability. The new browser suite exercises the real prepare/stage/settle/save functions through the protected interface.

## Alternatives

- Use an anchor flag or a localStorage marker alone: known old clients could ignore it or overwrite it.
- Reuse the version-one anchor writer: an already-issued historical plan could race protected writes.
- Restore a sealed flag after a failed wallet operation: unsafe when the commit outcome is uncertain.
- Give the new coordinator a general initialize or import method: increases the chance of accidental wallet resurrection.
- Automatically upgrade a surviving version-one anchor: its previous seal is not protected freshness authority.

## Consequences

The design is intentionally conservative: loss of an anchor, a reserved or malformed record, missing wallet or incompatible database version blocks mutation. An exact sealed checkpoint can be retried idempotently; after revocation at the same revision, a new seal requires a later successful mutation. Creation uses an atomic IndexedDB upgrade transaction, whose durability is browser-controlled; strict durability is requested and checked for normal anchor and wallet write transactions. This is not a proof of persistence across device failure or entire-origin loss.

This coordinator is not connected to production route selection or the player's actual profile. It does not implement a restore/reservation activation coordinator, implicit old-anchor conversion, worker/entry admission or arbitrary historical localStorage-only writer revocation. Same-origin code deliberately bypassing the application protocol is outside its guarantees. The current binding is explicit and checked against wallet metadata and origin, not a claim that the live retirement marker has been independently observed at a production entry point. Production integration must verify that separately and route all bound-workout/controller operations through the same coordinator without nested-lock deadlock.

## Verification

Permanent tests: src/lib/profileProtectedWriter.test.ts and qa/protected-writer-e2e.mjs. Use actual IndexedDB, actual Web Locks, disposable synthetic Chrome profiles and loopback-only origin. Require old adapters and old issued plans refused, atomic initial anchor abort, exact seal retry, strict revocation abort with no wallet mutation, completed revocation before callback, failed wallet operation retaining revocation, actual reward staged and paid once, interrupted settlement retaining the journal, stale and empty-state refusal, corrupt bytes retained, missing wallet never recreated. Recheck previous fence and anchor browser scenarios and full production regressions.

## Rollback

A discrepancy in anchor state or wallet bytes, stale-file admission, duplicate payment, hidden initialization, or source drift blocks integration. Restore only the three saved source preimages and remove only the two new test files after exact hash checks and explicit rollback selection. Never downgrade or delete a player's database. No owner migration is authorized.

## DELTA

Adds a reusable protected writer and protected seal path with actual journal integration tests. No production route or restoration authority granted. Next: bound-workout/controller capability integration, explicit safe reservation and recovery activation with fresh generations, and production admission. BF-102 remains open.
