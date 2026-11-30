# BF-102 / BF-107 — ordinary save reward-ledger write fence
Date: 2026-11-30. Status: PASS_LOCAL_PATCH / NOT_RELEASED.
Workspace: E:\github\BODYFORGE; HEAD a46078e91f3cb3c9020c55492d833c3eba430b4d (main). User's dirty tree retained.
Basis: BODYFORGE_MASTER_ROADMAP_20261124.md R0/R1 and BODYFORGE_EXECUTION_PROMPT_20261124.md section 5.
 
## Defect and decision
A profile with 65 paid workouts and a capped 60-row legacy display history could accept an ordinary save that removed or replaced the ID of an older paid workout. Two new negative tests failed against the pre-patch source (actual saved, expected recovery-required; exit 1), while ordinary purchase/new workout passed. This is synthetic reproduction, not evidence that the owner's save was damaged. The patch passes the existing decoded prior profile to prepareStoredProfile and requires every known previously credited ID to remain in the normalized proposed ledger before any primary or backup write. Does not change reward rates, save keys, schemas, import/recovery policies, or UI.
 
## Scope and reproducibility
- src/lib/progression.ts: before 25413 bytes, SHA256 565b0db0f2ba8defdfb4ee22a4941722d246e0e26ed5f06abab717ca577df5c; after 25808 bytes, SHA256 2dabcea3891e3f0b81f87025ca32f0e69ec562aa4e10aec80050cbc2244e3204.
- src/lib/rewardLedgerWriteFence.test.ts: new, 3271 bytes, SHA256 1541ccf83b591fb3d2c788768d2ba1966a65278b05bd3e9ecccc33d96969051a.
- Original 24 dirty paths independently compared by SHA256, zero mismatches; unrelated concurrent docs/AVATAR_ASSET_LICENSE.md modification observed and left untouched. No git reset, clean, stage, commit, push or deployment.
- Rollback: only if current file hash still equals the after hash, restore .bodyforge-qa/bf102-ledger-write-fence-20261130/progression.ts.before (verified pre-image); remove the new test only if its hash is unchanged. Never roll back other work.
 
## Actual gates
| Gate | Result |
| --- | --- |
| RED, three new tests on original source | 2 fail / 1 pass; exit 1, expected |
| Focused Vitest after patch | 139/139, 7 files, exit 0 |
| Full Vitest after patch | 1581 pass, 1 skipped, 162 files, 348.83 s, exit 0 |
| TypeScript/Vite production build after source write | exit 0; entry index-B8euehfj.js |
| Bundle on demand | exit 0; entry 395647 bytes, camera 154276 bytes, 20.4% reduction vs 496761 baseline |
| Production preview, exact entry + pose SHA | 49 assertions, 3 cases, exit 0 |
| Dedup recovery on actual Vite dev + Chrome/IDB | 42 assertions, exit 0 |
| Multitab on actual Vite dev + Chrome | 37 assertions, exit 0 |
| Journal full on actual Vite dev + Chrome | 189 assertions, 3 controlled renderer crashes, exit 0 |
| git diff --check | exit 0; line-ending warnings only |
 
The first full Vitest invocation started before the patch (1578 pass, 1 skip) and is not a clean postpatch run. Its following build and bundle ran after the patch. The second full invocation started after the patch and completed successfully. Initial dedup attempt on production preview rejected with QA_INFRA_BLOCKED exit 14 (requires dev source module); rerun on isolated Vite dev passed. All owned Chrome profiles cleaned, own loopback servers stopped. Existing user browser and save never used. Build warning: Avatar3D chunk 845.05 kB minified; not treated as failure or resolved.
 
## Evidence
All local evidence under .bodyforge-qa/bf102-ledger-write-fence-20261130/ (ignored by Git).
- source-manifest-v2.json: 511 files (src, public, qa and build config), 67257 bytes, SHA256 6891c60ab92f7e0155172ff0b0c9307d341345ae9d58c17522aa92c9ef4898f1.
- dist-manifest.json: 82 files, 11247 bytes, SHA256 5e1292cd61fde634883966c43b83efb5951335a02eaa3270c2f93c118dfd9550. Both manifests re-read with zero file hash/size mismatches. Manifest generated after build and start of full postpatch run, not a pre-build immutable snapshot. The preliminary source-manifest.json is superseded (incomplete enumeration).
- Entry SHA256 abccc7d7559c49ce899c0b9849ec7b9934a77054d5c08ce41000f0c623e60f59; pose SHA256 e9908d93c455a67c6037c35d8c72a960f4fb339ebacd3020aceae279be9b2933 (browser read-back).
- postpatch-unit.log: 84892 bytes, SHA256 8f74e03d964d2e18d9996bffcb81da675c37f1a7c04a5ced350ef8006ff648e9.
- focused-unit.log, red-test-summary.log, baseline-build-tail.log, preview-finish-save.log, dev-dedup-multitab.log, dev-journal.log: tool output captures.
 
## Boundary and next
This is a local regression fix, not a claim that R1 as a whole, real hardware camera recognition, Android, complete release QA, art review or AAA certification is complete. A pre-existing already-truncated but syntactically valid persisted ledger remains a separate candidate for a read-side consistency test, especially where lifetime totals exceed unique known IDs; do not infer missing IDs from last-60 or break compatible legacy imports. Next: reproduce separately, assess compatibility, then patch only if proven. No new economy or content activation without roadmap dependencies/ADR.
