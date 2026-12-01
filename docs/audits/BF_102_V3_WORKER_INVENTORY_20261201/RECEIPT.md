# BF-102 — V3 mounted-route worker inventory fence

Date: 2026-12-01
Status: PARTIAL — scoped patch and pinned-artifact tests PASS; whole-worktree closure BLOCKED by concurrent source drift.
Workspace: G:\github\BODYFORGE
Observed HEAD: 3941ea8d8e2f90cd14290201d7a16056059f425a (no commit created).
Predecessor: docs/audits/BF_102_LEGACY_WRITE_FENCE_20261201/RECEIPT.md
Evidence directory (local, ignored): .bodyforge-qa/bf102-real-worker-probe-20261201/

## Reproduced defect and decision

The prior V3 gameplay store checked the retirement marker/controller synchronously but did not check current inventory on every operation. A service worker may be registered and activated without controlling an already mounted document. See the platform API distinction:
- https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/controller
- https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/getRegistrations

A disposable same-origin Chrome shell fixture on the preceding pinned production/cutover artifacts reproduced a mounted V3 claim after worker registration, with controller still null: synthetic coins 135 -> 145; V3 revision sequence 1 -> 2; 39 assertions and deliberate counterexample exit 16. The controlled new document refused as expected. Legacy source stayed exact.

Decision: use the existing asynchronous authority inventory as fail-closed preflight for V3 read and transaction operations. Keep synchronous marker/controller/abort checks in the draft; recheck inventory after a successful read. No changes to the wallet schema, rewards, workout journal format, production migration default, or public assets. Alternatives rejected for this patch: relying on focus or controller-change hints; treating a null controller as proof of no registration; changing the legacy storage authority protocol without a separate gate.

Inventory is a point-in-time observation, not an atomic lease over arbitrary worker registration. The residual race between the async check and an independently initiated registration is not proved absent. Older arbitrary clients, the earlier legacy-only intermittent overwrite, mixed-origin authority and field-device acceptance remain separate gates.

## Scope / exact rollback

| Path | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profileCutover.ts | 17ccfa4dcf8d61c7442c090f7314f4f571b8292db78e921b1a7ecab747dc3083 | 9a16b4abbe1b3c2e896aafefcd79997d1794265fe766fb98489a0c3145cbf56c | 14400 |
| src/lib/profileCutover.test.ts | 5e13ed85127ad7ae8ccbfdce0a04ae3abeb39f8c3f73f0d67cab988344b7b1d6 | a31a6ec9ac55a7b511c96ab80c4aa7f5d789ad28f7c385beeb495a0a8a626826 | 14732 |

Both were existing untracked worktree files, preserved with exact preimages under evidence directory. Rollback is only restoration of the matching .before file after comparing the current file to its exact recorded after hash; do not restore other files or reset/clean the tree. Before hashes verified again after patch. No additional product sources modified by this batch. The browser repro/runner is local scratch QA, not added to the release pipeline.

## Verification

- RED: three added regression cases failed on unmodified implementation (7 passed, 3 failed; exit 1), including false/null inventory and rejected/cancelled/stale-marker paths.
- GREEN: 25 focused tests across profileCutover, profileCutoverRecovery, legacyWriteFence, profileEntryGate passed (exit 0).
- FULL: npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 178 files, 1696 passed, 1 skipped, 0 failed; exit 0.
- npm.cmd run build: exit 0. Existing chunk-size warning retained.
- npm.cmd run qa:bundle: exit 0; entry 387074 bytes, gzip 119271; camera chunk 154276; 22.1% reduction against stated baseline.
- Source preflight: exact 572-path inventory; only two intended files differed from predecessor manifest. Source freeze after full unit/build/bundle PASS.
- Compiled legacy-cutover regression on exact hash-pinned local production files: 250 assertions PASS, exit 0, owned Chrome cleanup PASS, two owned servers closed.
- New real-worker shell fixture (same code as newly compiled generated worker; only embedded manifest replaced, 94 local entries retained, seven remote model/WASM entries excluded): 39 assertions PASS, exit 0. Same claim enabled before attempt, one active registration, no controller; coins 135 -> 135; revision unchanged; no legacy writes; newly controlled root and entry served by actual worker, controlled V3 route refuses gameplay; no camera/uncaught errors. Owned Chrome and server cleanup PASS.
- Artifact byte inventory was checked again after browser runs before the source-freeze assertion.
- Overall browser runner exit 1 at final source-freeze assertion (OfflineReadinessPanel.tsx changed). Both browser child tests had already exited 0; neither is a verification of the subsequently changed combined worktree.

## Artifact identity (tested snapshot)

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| dist canonical manifest | 95 | 36171274 | e348515b7087c25596c89be0377c72be0f8a41725ce6156bae444ccfc3322e73 |
| compiled cutover canonical manifest | 85 | 36101801 | a87d0525bb075a98f53cdada1e1a6f57c2428a390d890298d45c9aa5a5344e0a |
| production entry assets/index-IhJZC1o8.js | 1 | 387074 | 1e8f0f4ae7d6e702e835215f510a1b63a0d585ac0e953a6ea0e7b69217ffc9a6 |

Production worker SHA-256: 27c862e6b215f8bbe32a7d692b496e97c74ecfbb553c0919729a99fba9360a06.
Local shell fixture worker SHA-256: 18797f78ca08e894a56fcc704ff9e1cdd6e6a7c51344d59b5efc5d9ba1ead264.

## Deviations and remaining gates

Initial scratch probe failed to parse UTF-16LE PowerShell log (exit 1); fixed its reader. Full training-worker probe subsequently timed out awaiting activation (exit 1); external model/WASM network requests were prohibited by the browser fixture, so the training-worker install path was not established. The isolated local-shell fixture tests worker lifecycle and wallet fencing, not real offline model availability. No external model download, physical camera, Android/APK, user profile, deploy, push, commit, or whole-game release certification.

The final source inventory changed outside the two-file scope during browser QA:
- src/components/OfflineReadinessPanel.tsx
- src/lib/offlineClient.test.ts
- src/lib/offlineClient.ts

Those changes were not overwritten. Final own-file hashes still matched the intended patch. The new combined worktree must be frozen, reviewed and rerun before claiming BF-102 or release PASS. Do not start another conflicting product patch while this ownership boundary is unresolved.

## Evidence file inventory

All paths below are relative to the local evidence directory above. SHA-256 is over actual bytes.

| File | Bytes | SHA-256 |
|---|---:|---|
| profileCutover.ts.before | 13979 | 17ccfa4dcf8d61c7442c090f7314f4f571b8292db78e921b1a7ecab747dc3083 |
| profileCutover.test.ts.before | 12583 | 5e13ed85127ad7ae8ccbfdce0a04ae3abeb39f8c3f73f0d67cab988344b7b1d6 |
| unit-red.log | 9056 | 44eb07582869a57874d12bab6c12a7ecb50346571a9052ceb24e0fe1624dbb95 |
| unit-green.log | 3288 | 342c2f8e7ed6cdbd7e30ef62863327f1c63c4e26461ba273a87d4e4bb1fa7d2a |
| unit-full.log | 145296 | 5c32eb24878ae711b6eb3ab3f5bbb341cf9fe7e88ce1aac97676e1cb8ae96e16 |
| build.log | 9432 | 587f0ce8855938d92a47d69ebfaef5e67ab117af741891c7dfe7869832d77157 |
| bundle.log | 1442 | 53a415b20c599fd1be049090402ec833ac94ae5c67f5332707e1a8bb07e8d3ab |
| source-before.json | 102941 | 4b81f1f4f6d2a77ae89bdf7c1b0a9ab003f2682f51e3eedb09ff43bc3b7bc129 |
| qa-status.txt | 67 | f05e26bd50bd020032abbb2300ced4850dfce4eb02d806b7c8dcc4aaae05468c |
| real-worker-shell-probe.mjs | 29552 | 8fbd1c52e63d34e2adcfba55d92a5d55c743eee54da5ccc69cbb39cc518a86fc |
| shell-probe.log | 3998 | 7838c3d03733435c7a1a9b655c60af20cf969bedcbf156d21aea4e236d24e5be |
| run-green-browser.mjs | 6707 | a5848cf202c8942d15671cc65c6372aff26948b7435b69972d842f8acfad166e |
| real-worker-shell-green.mjs | 29499 | e5408139c3a00111ca631a2172b09009467b9ee9a142fcfad998e883c9d81f28 |
| cutover-green.log | 1586 | a238abc5df73c4a4ad601cd6e0cafde8a16a7d395502f87a1aee4ea3a70a30ff |
| shell-green.log | 1555 | fa46a1a5f0b723ba356864a16b804663297883d7684fbc3347c20a4fed07ad1d |
| dist-manifest.json | 12628 | e348515b7087c25596c89be0377c72be0f8a41725ce6156bae444ccfc3322e73 |
| cutover-manifest.json | 11291 | a87d0525bb075a98f53cdada1e1a6f57c2428a390d890298d45c9aa5a5344e0a |
| probe.log | 1988 | da205796bd62b7a352d45f36114b73c31c6b294fe6899d5a5ddcf1dfff1b4370 |
| probe2.log | 2792 | aa5e367ecc1324655ff5f8f4eb9481bd3348b44ab2a605671555417fa3968862 |
| source-drift.json | 807 | 84e316ba56b175cf0184549be91e38c5990bb89d23ea2809be850a0ae92b0f46 |
