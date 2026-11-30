# BF-102 / BF-107 - read-side reward ledger fence
Date: 2026-11-30. Status: IMPLEMENTED_LOCAL / TARGETED_PASS / INTEGRATION_BLOCKED / NOT_RELEASED.
Workspace E:\github\BODYFORGE; HEAD a46078e91f3cb3c9020c55492d833c3eba430b4d.
Basis: BODYFORGE_MASTER_ROADMAP_20261124.md and BODYFORGE_EXECUTION_PROMPT_20261124.md. Desktop only.

## Product change
An identified profile whose syntactically valid paid-workout ledger loses an old ID can otherwise pay an old settled workout again. Three negative tests reproduced this on the preimage (3 fail, 26 pass). The new check only uses comparable evidence: a same-profile backup with a complete unique paid ledger, covered visible rows, positive safe lifetime count not exceeding the primary count. Missing known IDs force recovery-required, preserve readable primary XP/coins/history, and suppress ordinary writes. The backup inspector uses the same check. No invention of missing IDs; later/foreign backup and compatible anonymous/partial legacy profiles are not rejected merely for count inequality. No reward rates, save keys, or format migration. This does not detect every corruption when no trustworthy comparable backup exists.

| Source | Before SHA256 | After SHA256 | After bytes |
|---|---|---|---:|
| src/lib/progression.ts | 2dabcea3891e3f0b81f87025ca32f0e69ec562aa4e10aec80050cbc2244e3204 | 7a9602b3097c02964757f0901afe9a3eb90385b0a5b329021ccf6d0e08e93c9c | 27833 |
| src/lib/progressBackupInspector.ts | c0303d46d4586ce7d962ab9422e396923d5b2a7a5a488d8c0d0c739fd03fe8a2 | 6e996e5115765eeBC7359a5c8cfce61e72a88cd21619c6a8d0e14bb87d3a0030 | 8705 |
| src/lib/dedupRecovery.test.ts | 91e3135871c299bbe8a3ca6bed416124c59a4eb66a858f5c388cf9093c99aad2 | f9ad45208f3c39ede232a73e28377bd892bca6f980968c4c11141718ef30defd | 13365 |
| src/lib/progressBackupInspector.test.ts | 9868ce56dd00281b5e55091388bb28b7fab36f42dc083ce5516d75fc29cc9c2a | 9ec6978d065ce7f34feb34a9652932172f072f7b2faf296211f09e98c47f83c6 | 9098 |

Rollback only when current target hash equals its recorded after hash: copy corresponding basename.before from .bodyforge-qa/bf102-ledger-read-fence-20261130. Verify preimage hash after copy. Do not reset or clean the tree.

## Actual gates
| Gate | Result |
|---|---|
| Focused Vitest | PASS 269/269, 12 files, exit 0 |
| Full Vitest after patch | FAIL 1585 pass / 1 fail / 1 skip, 162 files, 296.45s; eye texture test timeout 5000ms |
| Isolated eye test, unchanged timeout | FAIL 3 pass / 1 fail; timeout reproduces without own competing browser QA |
| TypeScript/Vite build | PASS exit 0; entry index-C-OrHsCF.js |
| Bundle on demand | PASS entry 396213 bytes vs baseline 496761, camera 154276 bytes, reduction 20.2%; Avatar3D chunk warning remains |
| Real production-preview finish-save | PASS 49 assertions, 3 cases |
| Real production-preview mobile emulation | PASS; synthetic camera, no physical phone |
| Vite private path protection | PASS 17 cases |
| Chrome/IDB dedup, removed ID | PASS 42 assertions |
| Chrome/IDB dedup, substituted ID | PASS 42 assertions |
| Chrome/IDB dedup, original malformed ledger | PASS 42 assertions |
| Current source multitab | FAIL exit 16, stale second writer overwrote acknowledged 110 with 900 |
| Control multitab with exact two product preimages | PASS 37 assertions; single control not proof of no regression |
| Independent synthetic Web Locks/localStorage | stale reads 2/12, both eligible for stale overwrite |
| Independent strict IDB CAS prototype | PASS 30 competing pairs, 30 stale rejections, 30 aborts preserved, 30 independent-page readbacks |
| Full journal current run | NOT RUN: conditional gate stopped after multitab failure |
| git diff --check | PASS exit 0, line-ending warnings |

## New critical blocker: shared storage revision
P0 release blocker. The actual two-page QA observed Web Locks handing off correctly, but B saw stale localStorage before it even called saveProfile. A saved 110; B had expected 100 and read 100, saved 900, primary final 900 and backup 100. Synthetic fixture, not evidence of damage to owner profile. An independent experiment reproduced stale reads without importing any product code. Thus a browser visibility race is established; contribution of the current patch to frequency is not established. Do not hide the failed gate by retries or sleeps. Prior success is not a universal concurrency proof.

Reference: WHATWG HTML Living Standard, Web Storage, https://html.spec.whatwg.org/multipage/webstorage.html ; cross-agent-cluster interaction is not defined and authors should assume no locking mechanism. W3C Indexed Database API, transaction scheduling, https://w3c.github.io/IndexedDB/#transaction-scheduling ; overlapping readwrite transactions are ordered.

### Proposed design decision (not accepted, not activated)
Use an IndexedDB transactional compare-and-swap revision authority for the full profile mutation protocol. Compare expected revision and commit next authoritative state in one readwrite transaction; acknowledge only after transaction complete plus read-back. Existing localStorage is legacy input/mirror, not a second authority. A journal transaction must preserve one-time reward and settlement semantics; recovery/import/epoch and backup inspection must use the same authority. Reconcile or quarantine ambiguous two-store states, never silently merge wallet values. Explicit migration and rollback design required before activating this on a real profile. No automatic migration or DB schema writes to the owner's data were made.

Alternatives: arbitrary delay, extra localStorage read, storage event or BroadcastChannel alone cannot prove fresh state; keep old protocol as temporary single-tab usage only; a second independent authority without crash reconciliation is rejected. Price: asynchronous state boundary and migration/rollback complexity. Required acceptance: old format preservation, monotonic full paid ledger, concurrent stale writers, zero-write conflict, quota/abort, process death between every stage, import/restore/epoch, journal replays, same-tab successive purchases, previous-client behavior, unavailable IDB, real browser readback. Test all first in disposable profiles; explicit migration authorization; no live activation until all mandatory gates pass.

## Evidence integrity
Evidence directory .bodyforge-qa/bf102-ledger-read-fence-20261130/ (ignored by Git).
- source-manifest.json: 511 paths, 67257 bytes, SHA256 7087a58a1b65f4fc8e51b485be4f1d80c7ccbe93057b6a1e1cd5298e3c2da09c. At earlier check zero drift. Final check: 2 mismatches, qa/avatar-lifecycle-e2e.mjs and src/components/Avatar3D.tsx, concurrent work preserved. Hence tested snapshot is not the final current complete source tree.
- dist-manifest.json: 82 paths, 11247 bytes, SHA256 fabf1a25848f9d48798ab8214fe920118a2cae41e37e510639987d00975525bc; final mismatch 0. Entry SHA256 b6fb16d2f9ded39a4d76f0866eea04021a7e85f82631c0a52cfd187b00a20319.
- intake-dirty.json: 3992 bytes, SHA256 033f91e8908f188a6bb116f48f3e231c16ac875d33394fc40320c15c33cb9701; 34 unrelated paths, final 32 identical and 2 concurrent changes above.
- postpatch-unit.log: 86764 bytes, SHA256 c78c61e4b8c1e0232159291dd169664f75e5e2dbb0d0a2e7efea4b5c2e5e42a2.
- eye-isolated.log: 5286 bytes, SHA256 01ff8b5287664988fc4b007e88df5980e5ca08ef3e7b03f8a02b921b02b56861.
- dev-multitab.log: 7002 bytes, SHA256 2f9d0ad8020289a3e86f6040d6a8c7baf2bad128786fb2886bda052581f8b40c.
- control-multitab.log: 9636 bytes, SHA256 f3858a08ada1d0bcdacbf4b2c71d79d80b7ca70cf115e9ed6ccc2c16807fe379.
- profile-cas-spike.mjs: 5906 bytes, SHA256 acb3d5699b624b33e855b336a4f3b8e03485be19b03a7802d11482cbabab52a9.
- profile-cas-spike.log: 1642 bytes, SHA256 90991bf1858e1b115b35d0edd93466ad47d3a1b6b8fc6ec7f5cd8600e012081a.
- Additional red/build/bundle/preview/three dedup/privacy logs and exact control-vite.config.mjs, journal-pair-e2e.mjs retained in same directory.
- Initial PS logging/relative-path setup errors were corrected before definitive runs; no product mutation by these errors. All owned browser cleanup gates passed; only own servers stopped. No actual user browser/profile read, APK/AAB, commit, push or deploy. No full repeat after isolated eye failure and concurrent source drift. No release certification.

Delta: narrow read fence implemented, real cross-tab defect exposed, transaction spike measured.
D: exact local source changes, evidence logs, rollback preimages.
Omega: local targeted verification only; integration BLOCKED.
Lambda: reopen after production revision protocol and eye regression addressed, exact full test/build/browser gates on a fresh stable snapshot. Phone-dependent field validation remains deferred.
