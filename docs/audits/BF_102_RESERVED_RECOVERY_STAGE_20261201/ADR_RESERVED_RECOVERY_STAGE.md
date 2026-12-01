# ADR BF-102 - Reserved recovery staging

Date: 2026-12-01
Status: implemented locally; synthetic recovery staging accepted. Activation and production admission remain open.

## Context

The protected writer excludes the observed version-one wallet and anchor clients while version-two databases survive. A sealed checkpoint matches an observed quiet wallet revision; an independent protected anchor can survive loss of that wallet. The existing reservation protocol gives a unique reservation ID and target generation, but intentionally did not create a replacement wallet. Replaying a checkpoint directly into a new active wallet would violate generation-specific binding and could allow stale or conflicting state to become authoritative.

## Decision

Add explicit stageProtectedRecovery(factory, json, binding, decision, signal), with stage, resume and cancel decisions, in the protected anchor coordinator. Validate canonical checkpoint bytes, exact binding, digest, semantic history and bounded packing before any durable mutation. Require the local loopback origin, shared profile lock and the actual version-two protected anchor.

For stage: require the exact sealed checkpoint and observed absent target; acquire and read back a strict durable reservation for a fresh generation. For resume: require the existing matching reserved record, never allocate another generation. Unknown inventory, historical anchor versions, competing profile databases or conflicting checkpoint bytes deny admission. Recheck the reserved anchor immediately before potential creation.

Only a genuinely absent target may be created. Create version-two schema, head at targetGeneration:0 and every packed record in one IndexedDB versionchange transaction. Abort on unexpected old version, cancellation, timeout, schema/readback mismatch or failed record operation. Never clear, upgrade or seed an existing target. Independently reopen the version-two physical partition and decode all logical records, requiring exact revision and original logical bytes. Verify the same reserved anchor again before acknowledging staging. Exact existing staged state may be acknowledged by readback only.

All logical bytes, including historical authority metadata, are retained. The head generation is deliberately new and sequence zero. The existing gameplay gate denies it; old version-one clients cannot open the created version-two target. The reservation is not consumed or changed into a seal. No application entry point invokes this function automatically.

## Alternatives

- Reuse the old generation: stale clients could mistake a recreated database for the previous authority.
- Overwrite an existing target: risks destroying newer, partial or disputed evidence.
- Create schema and records in separate transactions: an interruption can leave an empty or partially initialized database.
- Generate a new reservation for every retry: introduces competing candidate generations.
- Activate immediately: cannot prove an atomic transition across wallet, anchor and retirement marker; the current recovery file/metadata contract binds the previous generation.

## Verification

Permanent unit and actual Chrome scenarios: profileReservedRecoveryStage.test.ts and qa/reserved-recovery-stage-e2e.mjs. Use disposable profiles and local loopback only. Exercise a real protected workout and exact parked preparation, protected sealing, actual target loss, aborted reservation transaction, aborted target versionchange transaction, concurrent resume, exact logical readback, same-revision drift, old version and existing-empty-target refusal, loss of authority, and denial of gameplay on staged state. Test initial admission failures separately. Regress the previously accepted protected controller, writer, fence and anchor protocols and compiled production routes.

W3C Indexed Database API 3.0 (https://www.w3.org/TR/IndexedDB-3/) describes exclusive upgrade transactions and abort rollback. Web Locks API (https://www.w3.org/TR/web-locks/) describes cooperating cross-context serialization. These mechanisms do not make separate databases one atomic transaction. Versionchange durability is browser-controlled; strict durability of anchor transactions is requested and checked.

## Consequences and limits

A durable reservation can remain after an uncertain or aborted target operation. Explicit resume can observe or reconstruct that same staged generation from the exact file; no automatic retries or new generations. An existing mismatched target or missing anchor blocks recovery and preserves available evidence. The protocol is cooperative and local, not a defense against arbitrary raw same-origin storage edits, complete origin loss or old code recreating a version-one target after loss. Tests cover genuine transaction abort, not physical power loss or a killed OS.

The current entry and protected gameplay paths remain blocked for the staged generation. Activation requires a separate generation-specific authority transition, exact staged-state validation, safe reconciliation of live retirement marker and worker state, and fault-injection/resume acceptance. No owner migration, file import into the actual profile, native build, release or remote publication is authorized by this decision.

## Rollback trigger

Any overwrite of an existing database, implicit activation, competing generation, changed logical checkpoint bytes, lost reservation or unacknowledged mutation blocks further integration. Source rollback restores only the two exact saved preimages and removes only the two exact added tests after checking their current hashes and explicit rollback selection. Never delete or downgrade a player database to undo code.

## DELTA

Adds a local, resumable preparation path for a protected recovery target at revision zero. BF-102 remains open; staged state does not grant gameplay authority.
