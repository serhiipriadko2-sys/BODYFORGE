# ADR-BF102-20261130-v2: partitioned transactional candidate and verified copy
Status: IMPLEMENTED_LOCAL for isolated candidate; PROPOSED for production adoption. Not a release or activation authorization.

## Context
The previous candidate single head retained all exact strings but rewrote the whole logical snapshot for a wallet change and capped the total at 16 Mi UTF-16 code units. The previously reproduced legacy localStorage stale-writer issue remains P0. See the BF_102_TRANSACTIONAL_PROFILE and BF_102_BOUND_SESSION receipts. W3C IndexedDB transactions can span multiple object stores atomically; the HTML standard does not guarantee localStorage interaction across agent clusters. The current offline worker explicitly avoids skipWaiting/clients.claim; a worker update does not itself revoke all existing document code.

Sources:
- https://www.w3.org/TR/IndexedDB/
- https://html.spec.whatwg.org/dev/webstorage.html
- https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
- https://github.com/GoogleChrome/web.dev/blob/main/src/site/content/en/reliable/service-worker-lifecycle/index.md

## Decision
1. Keep v1 isolated and intact. V2 has a distinct database namespace, a revision store with generation/sequence, exact sorted key list and logical code-unit count, and a records store keyed by each raw storage key. Both stores share one strict IndexedDB transaction. Validate the observed record set and compare revision before the synchronous draft; put/delete only changed rows; re-read full logical state and resolve only after oncomplete. Invalid or orphaned records fail closed. No auto-create on read, auto-upgrade, deletion, or fallback.
2. Maintain per-row 16 Mi code-unit, total 64 Mi code-unit, and 100000 entry application limits. These are engineering bounds, not browser quota promises. A full snapshot is still cloned/read for existing synchronous draft semantics; repeated full historical baselines still grow with history. Do not extrapolate desktop fixture performance to phones.
3. Add a distinct exact JSON candidate-copy format. Freeze a point-in-time revision, require quiet fully accounted paid history, and hash the canonical payload with SHA-256. Inspect strictly, issue an immutable in-memory plan, require separate explicit copy decision, initialize only an empty isolated v2 target, verify a new revision and exact entries. SHA-256 detects accidental damage; it does not authenticate a local file or prove anti-cheat. No copy of auxiliary settings, unresolved preparations, active/quarantined rows, damaged or disputed history. Exact recovery-evidence export remains available separately.
4. Candidate settings support download, strict UTF-8 read-only inspection, cancel and explicit restore only when a distinct destination factory is injected by QA. No automatic selection of destination as the active profile; the ordinary App still routes to legacy. The v2 copy test is not a legacy-to-v2 production cutover.

## Alternatives and consequences
Rejected: silently raise the v1 single-head bound; overwrite existing stores; drop settled originals to reduce size; automatic restore on file selection; automatic production migration; treating a new service worker or BroadcastChannel message as proof of exclusive authority. A narrower v2 row store reduces write amplification, but full readback and original-baseline repetition remain. Long histories, browser storage pressure, abrupt shutdown and mobile memory require further measurements. The candidate-copy file limit is 128 MiB UTF-8 bytes; larger or nonquiet sources need an explicit evidence/recovery path, not lossy truncation.

## Verified acceptance at this checkpoint
Source candidate Chrome test covers v1 regressions, 10 v2 competing pairs, actual atomic abort, failed write readback, missing rows, orphan records, v1-to-v2 exact copy, 1024 synthetic paid histories, 57,996,583-byte candidate copy, two changed wallet rows and one head update, and actual v2 settings file flow including tamper, cancel, explicit copy, independent reopen. Source candidate gate is still separate from production multitab and full release. See the accompanying RECEIPT.md for exact gate results and manifests.

## Production cutover gates (not implemented/accepted here)
- Reduce or bound repeated baseline storage with exact reversible proof, and avoid full-history clones in ordinary mutations while preserving evidence, paid identities and atomic revision. Measure large histories, quota failures, cancellation/unknown commits, interrupted/renderer-crashed transactions and real-device memory/latency.
- Establish explicit safe handling of orphaned prepared sessions, retaining evidence and never silently deleting a live or staged session. Add positive and negative tests of late completion and reset.
- Complete auxiliary capture/restore, unresolved/opaque recovery, import/reset/quarantine and version-aware reverse migration; preserve source originals.
- Inventory and fence all writable authorities (legacy web tabs, installed/offline versions, native surfaces). An unchanged old offline client cannot be assumed to obey a new version marker; same-origin checks, SW activation and a matching copy are not sufficient proof. Consider a separate-origin pilot with explicit verified import and an explicit warning against concurrent use of the previous profile; storage isolation does not prove old progress stopped or synchronize it. Choose activation/rollback protocol only after user-approved migration scope and tests for interruption before/after commit, stale old writers, unavailable new store and no legacy write fallback. Do not migrate owner data in this checkpoint.
- Require the complete production build/preview/source release gates including the reproduced multitab defect, all exercise/recovery modes, offline update and physical phone acceptance separately.

## Rollback
Code only: restore exact before images after verifying after SHA-256 for each changed path; remove only known new files after exact hash checks. Do not reset unrelated work. Existing v1 and legacy databases were not migrated; no production data rollback was exercised.

Delta: v2 row partition and verified candidate copy. D: scoped source diff and repeatable browser evidence. Omega: local scoped verification only. Lambda: re-open on any changed source, failing mandatory gate, unresolved capacity or migration/authority conflict.
