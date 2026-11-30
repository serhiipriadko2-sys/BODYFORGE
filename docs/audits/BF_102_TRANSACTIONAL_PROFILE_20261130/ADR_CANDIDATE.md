# ADR-20261130-BF102: one transactional profile authority
Status: PROPOSED for production cutover; isolated candidate IMPLEMENTED / TARGETED_PASS.
Scope: BODYFORGE desktop engineering. This is not a change to Iskra canon or a release authorization.

## Context and evidence
The previous read-fence receipt recorded an actual stale-writer overwrite (110 -> 900) despite correct Web Locks handoff. An independent experiment observed two stale reads in twelve trials. The lock excludes concurrent work but is not a cross-agent-cluster localStorage visibility contract. The defect remains a P0 on the current production route. See ../BF_102_LEDGER_READ_FENCE_20261130/RECEIPT.md.
References: https://html.spec.whatwg.org/multipage/webstorage.html ; https://w3c.github.io/IndexedDB/#transaction-scheduling ; https://w3c.github.io/IndexedDB/#dom-idbtransaction-durability .
The new isolated candidate tested real IndexedDB, 30 competing pairs, exact readback, rollback after abort, ABA, paid-ID continuity, and copying 65 legacy workout originals. It is not proof of end-to-end app migration.

## Decision proposed
Use one IndexedDB database and one transactional revision authority for ALL wallet, profile, reward-journal, import, reset and recovery mutations. Never run two writable authorities. Existing localStorage and durable journal remain read-only migration evidence after cutover, not a fallback. No automatic migration or cleanup of owner data.
- The candidate uses a bounded single head record and strict readwrite transactions. Each mutation compares a generation + sequence, applies a synchronous decision to a draft, writes the next revision, reads back the exact bytes, and waits for transaction completion. A failed/uncertain acknowledgement requires a read, not blind payment retry.
- Before a production route, separate durable original/result/checkpoint data into bounded records within the SAME transactional domain; measure realistic history growth, storage pressure and migration sizes. The present 16 Mi UTF-16 code-unit bound is a fail-closed candidate limit, not a production capacity promise.
- Make the production hook asynchronous at hydration and commit; keep the observed profile revision bound to UI mutations, stage immutable completed results even when foreground operations are cancelled, and settle each verified reward exactly once. An invalid or foreign journal row must remain exportable; valid independent rows may settle.
- Move the backup inspector, export, activity history, replacement/recovery, epoch, quarantine, and journal activation proof to the same authority. Preserve exact profile/backup/opaque originals and existing paid identities. Auxiliary settings remain separately observed; never silently copy or merge them.
- Use explicit reviewed cutover: establish an exportable source capture, quiesce all old writers including cached/installed old versions, prove matching captures, copy into isolated destination, verify exact contents and paid proof, validate destination on reload, then select new authority in a versioned protocol. Re-check source and route before activating. A caller-supplied third capture is not proof old clients are stopped. If old writers cannot be excluded or source freshness cannot be established, remain blocked. Consider a separate-origin pilot with explicit verified backup import; storage origin and install consequences must be disclosed before selection.
- An interruption before activation leaves legacy originals intact. An interruption after activation must restore or reopen the authoritative new state, never select stale legacy bytes because the new store is unavailable. Reverting code must retain its ability to read the new authority or require an explicit, losslessly verified reverse migration. Do not delete the old sources just to simplify rollback.

## Alternatives
Rejected: delay or repeated localStorage reads; BroadcastChannel alone; relying on Web Locks alone for fresh read visibility; best-effort writes to two authoritative stores. Temporary workaround: one tab only, not a concurrency repair. Keep candidate unreferenced by production until route and migration acceptance pass.

## Consequences / price
Async UI contract changes, explicit conflict handling, schema evolution, capacity management, backup/rollback compatibility, more comprehensive browser tests. Strict durability and exact readback fail closed where unsupported. Storage is user/browser-controlled, not an anti-cheat or universal physical-power-loss guarantee.

## Scope and next implementation checkpoints
1. Define production storage interface and authority states: legacy-read-only, migration-pending, transactional-ready, recovery-required, unavailable, conflict. Prevent legacy mutation fallback at every boundary.
2. Adapt useProfileStorage and completionPersistence to explicit revision receipts; adapt durableWorkout/durableJournal, workoutJournal and progression to the unified store. Preserve existing legacy APIs for isolated tests only where safe.
3. Adapt ProgressBackupPanel, activityHistory, progressBackup, progressExport, profileQuarantineExport, profileReplacement, profileReplacementRecovery, profileEpoch, journalActivationProof and durableJournalGate. Inventory every writer and reader, including old PWA/cache/native clients.
4. Implement deterministic copy/verify/activate/reopen protocol, interrupted cutover and recovery. No production activation by this ADR.
5. Require source-profile-transaction-candidate AND source-multitab; never substitute candidate proof for product proof. Extend actual app gates: stale writer, stale read, ABA, zero-write conflict, quota, abort, process kill between stage/settlement/activation, recovery, import/reset, duplicate/foreign/corrupt results, exact backup round-trip, all 8 exercise modes, purchases/daily claims, old-client and storage-unavailable behavior, full-history capacity/latency, offline/service-worker upgrade. Use disposable profiles, independently verify cleanup.
6. Re-run full unit/build/bundle and release QA from a stable manifest; separately record physical-phone field validation.

## Acceptance and rollback
Proposed, not accepted or deployed. Code-level rollback for this checkpoint uses only verified exact preimages in .bodyforge-qa/bf102-transaction-core-20261130/ and only when current target hashes equal the after hashes in RECEIPT.md. Do not reset unrelated changes. Migration/production data rollback remains not implemented and is a blocker.
Delta: transaction model and separate candidate evidence gate.
D: reproducible isolated tests and source receipts.
Omega: local scoped evidence; no live claim.
Lambda: reopen on any changed source, failing mandatory gate, inability to exclude old writers, or unverified migration/rollback.
