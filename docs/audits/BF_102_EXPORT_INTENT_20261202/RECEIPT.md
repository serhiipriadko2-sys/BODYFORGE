# BF-102 - Recovery export request stability, integrated

Date: 2026-12-02
Workspace: G:/github/BODYFORGE
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and overall release OPEN.
HEAD at integration: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81
Evidence: .bodyforge-qa/bf102-export-intent-20261201/
Predecessor candidate: .bodyforge-qa/bf102-export-intent-20261201/RECEIPT.md

## Implementation and scope

Rechecked the 596-path preceding admission source inventory with zero drift. No active QA process was observed at the integration gate. The previous admission unit/build completed but its compiled browser receipt was absent. Instead of assuming PASS, retained the earlier candidate and guard script, created a revised guard requiring exact current/preimage/candidate hashes and an independent fresh production preview. Only profileCutoverRecovery.ts and its existing regression test were replaced after retaining byte-exact preimages. The export request now pins the original origin/retirement and timestamp before the first asynchronous storage read. No storage format, schema, player data, routing or activation change.

| Path | Preimage SHA-256 | Integrated SHA-256 | Bytes |
|---|---|---|---:|
| src/lib/profileCutoverRecovery.ts | 0ab2a1ecabedb9007d0f24d22d1994eb597b2212c2fade20b750f5ca21cdf9b9 | 00d7da490705f38b8c74d6f142f58d958822c283da14b34bc5c2bfcb888a138e | 7821 |
| src/lib/profileCutoverRecovery.test.ts | 6d542f09e5ec4ff62547894f207e46b0ec73b7e8fe404d800264d14de07f7faf | bee02efa448d57944b70a2e207c8d39363ea72f176b6c6af9407f3f693870696 | 10108 |

Rollback if explicitly selected: after checking both current hashes, restore only the two exact .before files. Never reset/clean the existing worktree or downgrade/delete an actual player database. Rollback reintroduces the identified export request stability defects.

## Verification

- Prior RED: three failures/four passes; isolated GREEN seven passes; strict candidate type check; 24 differential browser assertions. Historical candidate only.
- Integrated focused: 6 files, 35 tests PASS, exit 0.
- Integrated full Vitest: 189 files, 1772 passed, 1 skipped (opt-in shoulder collision sweep), zero failed; 217.17 seconds, exit 0. First combined QA script stopped AFTER successful Vitest and BEFORE build on detected concurrent QA-only drift. The changed qa/offline-pose-pack.test.mjs is not included in Vitest (vite.config.ts includes src/**/*.test.ts); its independent node --test run passed 8/8. No whole-tree freeze claim for the original 596 manifest after that external edit.
- First integrated browser preflight refused the changed offline test path before starting Chrome. A PowerShell array wrapping error in the first scoped-runner preparation also stopped before browser launch; fixed on the next invocation. Scoped browser manifest explicitly excludes that one independent QA-only test, retains the other 595 exact hashes; 19 integrated export fault checks PASS, actual IndexedDB, exact synthetic physical/logical rows preserved. Six neighboring source-browser scenarios: 59 + 80 + 123 + 90 + 119 + 116 = 587 checks PASS. The 23 read-only finalized admission evidence checks are included in 116, not additional. Every test browser cleanup and private server shutdown verified. 595 hashes before/after each run.
- A guarded attempt to start a main-worktree build stopped when another QA-only file qa/interface-polish-e2e.mjs changed during re-freeze. Preserved both concurrent changes. Instead copied an exact isolated web-source snapshot of 598 files (596 tracked/untracked inventory plus two previous review images already in the historical exact web inventory). Only the two QA files differed from the integrated 596-path snapshot. Exact copied sources and 8748 installed dependency files (189135525 bytes) verified before and after; no downloads/installs, no environment or player storage copy. Isolated directory G:/Temp/bf-export-build-RdJ9LF retained for reproducibility. Actual TypeScript -b, Vite build, bundle gate, and exact-byte production preview exit 0. Build equivalent to package scripts; not a claim that the shared main dist was rebuilt. Existing 3D chunk warning remains.
- Compiled same-origin cutover 318 and independent anchor presence 120 assertions PASS, owned browser and server cleanup verified. 19 + 587 + 318 + 120 = 1044 integrated/current-snapshot browser assertions (overlapping scenarios, not independent samples). Historical candidate 24 excluded. Source/dependency and compiled artifact freeze verified. No physical device/camera test.
- The current patch bytes were read back in the actual working tree. VS Code open-source request issued; do not infer continued foreground visibility from this request alone.
- The shared computer experienced low available RAM (664-768 MB observed during isolated build), and parallel work on recovered activation/native zoom was observed. No unrelated process stopped. No further overlapping source edits authorized by this receipt.

## Artifact identity

- Web-source manifest: 598 files, SHA-256 f1c1fe0b45cdf62539024d759f8ee4489e2764440087ab5ac87c13f5b213bcf5.
- Dependencies: 8748 files, 189135525 bytes, SHA-256 43ba5de92163bcb75a08bf0c32e1319b2fd42d0346bb46fe33ca43e1a109815d.
- Isolated dist: 95 files, 36173372 bytes, manifest SHA-256 e8aea66d50cbb5dcd35eae3f911c21736c15a011737d95c5ace57d7b937ef722.
- Compiled cutover: 82 files, 36101544 bytes, manifest SHA-256 4db7d0fdbea604c3bd32ac99ce6e0a01bc4d7b6e88a75edfb9c14597d755eab1.
- Entry assets/index-BzLoq1yp.js: 367602 bytes, SHA-256 e65a2d1c6eb31ee52dc4039bfa7373669e2b9de3905348bd52b3eede56bc6ead. Gzip 113208 by bundle gate, camera chunk 154285. Entry reduction 26% versus historical 496761 baseline; not attributed to this patch.

## Limits and next step

No actual owner wallet, auto-migration, APK, commit, push or deployment. Finalized-generation gameplay admission and production protected routing remain open; the previous read-only admission evidence is not permission to write. Do not mix later source edits with this frozen result. The known legacy-only stale localStorage renderer counterexample remains open despite successful compiled migration tests. Full commercial release and physical device acceptance not established. W3C working drafts IndexedDB 3.0 and Web Locks describe transaction and cooperative-lock mechanisms; they do not prove cross-storage atomicity or app-level request invariants (https://www.w3.org/TR/IndexedDB-3/ and https://www.w3.org/TR/web-locks/).

Next: reconcile the parallel recovered-activation work and test explicit admission, fresh generation-specific checkpoint, live authority and protected gameplay path before production activation.

## Current working tree readback and evidence inventory

Scoped git diff --check: PASS. Current HEAD: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81. Changes/missing among 598 frozen paths: 0; additional listed paths: 0.

| Evidence file (relative to evidence directory) | Bytes | SHA-256 |
|---|---:|---|
| apply-guarded.ps1 | 4899 | 034566abbcd91af46cdd3212110d60e4ab42b23945e625fa6e1f9dc65eba5ddb |
| apply-guarded-20261202.ps1 | 4650 | 980c989f47fd9a29275f486bcac9d6fc8b4494ab028a26ce3e0cb4803223df13 |
| browser-integrated-scope.json | 78703 | 1f9601f3cf09111a1221da67f2db6df01cfa0939c825792a8b938bfa284c6977 |
| browser-runner.log | 1076 | 9afa35f7b48e8e7a033e3193e07f9d5c773a327df875780516c1af2feebcbb98 |
| browser-source.json | 49097 | a2af084671632158cd47c869afb298802e7ab943029b863fb5c8de4a2b610a12 |
| concurrent-offline-test.log | 1446 | d01d8fc40c415ab9a4c3361ed95999e1cf65a6ddf51ed70debfb362fadb45a07 |
| exportCandidate.ts | 7905 | ea360d9436f6f8f427ce5455c8495e84d7494585009e2704534cd72e3aafd1c0 |
| export-intent.patch | 4379 | 9105ac880e79fd6f65d6409a732252f31569f555c1a6aadc12d35985df897b8f |
| export-intent-browser.log | 442 | f220ec53ac6a1b3bd38d3d25a2b3b360201b754cb43b979de9a6c46c1ac927db |
| export-intent-browser.mjs | 11918 | d6dfad8d1df62b3dec55480f8e1d7704681aec9db04240d3ec12b838bb4a166f |
| export-intent-integrated.log | 419 | d53548a52a7faf268aa07522b1041a6cc63a38f8499c9b4e477dfeb4192b5ed6 |
| export-intent-integrated.mjs | 11310 | 82c14795c97677d13e1b263a6dce69613340703241d53ecb40503068c35796fb |
| focused.log | 1142 | 0e1380d2064f77f73dbf72e553c88c7cc6f5cafb6595c47b1a049e9bf6340f22 |
| green.config.mjs | 187 | 17543269a1aa6f74f3380d55e3afbf47d38ee1cfb43a748f0de0655f22eed100 |
| green.log | 534 | 0216ecf2e36b7badfd41a12a7dc5880d06aad0522af2eb5b7ea660784014df0c |
| green.test.ts | 10173 | 351215821dc5db5178b4e91609dcd24b81330d96dfb1cecea39de1a4791cef5c |
| integrated-browser-runner.log | 1782 | ce91df4f0ce65dd67c8d2f98698a0b05c36b3ca067d1468e523268b0997f599d |
| integrated-browser-scope-runner.log | 1030 | 9691a0dcc6749eaaebae2b6a1ca00ed95813052fe7125617bbc3824ca70130f7 |
| integrated-qa-status.txt | 70 | 95b04b8a65ec36bd6d0225e6a089169b627c2271904dc9411aea1b35c8876c76 |
| isolated-anchor-presence-green.log | 1108 | 25d0b84e37cb59ef29a11e2e6f2c88932b5bc0a220343827676cda556c6b4d11 |
| isolated-browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| isolated-build-dependencies.json | 1367942 | 43ba5de92163bcb75a08bf0c32e1319b2fd42d0346bb46fe33ca43e1a109815d |
| isolated-build-location.json | 165 | e68165fe834b0a711f52a6c734403c54f708d19c9df53cc05730c2d6084a61c4 |
| isolated-build-receipt.json | 927 | 7909befb6f054c9f557036e8378fa117e5027b0eacee769e097c767a3cf3e819 |
| isolated-build-source.json | 79117 | f1c1fe0b45cdf62539024d759f8ee4489e2764440087ab5ac87c13f5b213bcf5 |
| isolated-bundle.log | 279 | 2fec422c334ab4fd593172ac5e2e693f49551909e492c40b4e396504b403a9ce |
| isolated-cutover-green.log | 2063 | 65d08d874922c5c3775735d7a9fd486d347533368db581bc5175c2e1ac8aed16 |
| isolated-cutover-manifest.json | 10883 | 4db7d0fdbea604c3bd32ac99ce6e0a01bc4d7b6e88a75edfb9c14597d755eab1 |
| isolated-dist-manifest.json | 12608 | e8aea66d50cbb5dcd35eae3f911c21736c15a011737d95c5ace57d7b937ef722 |
| isolated-preview.log | 564 | 6072911195520cfefc955f97b46952c5386c8db19e523ba89bae096647d2b22b |
| isolated-production-runner.log | 2018 | 18cecf6fc26d5eb8a4c6d0d83d2e8aa6ccc05a3543c99935571e493b999200e2 |
| isolated-typescript.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| isolated-vite.log | 4678 | 6e5ec8ea492e57629a4c0d1bd7ae172b148c5055fe83dc31d19b62dff6c50884 |
| neighbor-status.txt | 388 | a70c7285dee19487de48e3ab47764ee74efbd58fc7cd7763ccf346a66c28556a |
| profileCutoverRecovery.test.ts.before | 7587 | 6d542f09e5ec4ff62547894f207e46b0ec73b7e8fe404d800264d14de07f7faf |
| profileCutoverRecovery.test.ts.candidate | 10108 | bee02efa448d57944b70a2e207c8d39363ea72f176b6c6af9407f3f693870696 |
| profileCutoverRecovery.ts.before | 7600 | 0ab2a1ecabedb9007d0f24d22d1994eb597b2212c2fade20b750f5ca21cdf9b9 |
| profileCutoverRecovery.ts.candidate | 7821 | 00d7da490705f38b8c74d6f142f58d958822c283da14b34bc5c2bfcb888a138e |
| protected-controller-e2e.log | 520 | a4a62e53c7a91877d34acd0fedae7cbcdb0150e26c309865a04c8367b785478d |
| protected-controller-e2e-runner.log | 1232 | 360110368ab9c6bdd15da05a6cc108724904af6c793b240295f6dfe9db85c94d |
| protected-writer-e2e.log | 577 | 2f9f462f6a5f56b4f360b0edda2acf9846bd6514f9286cc6811ad8c9063913a7 |
| protected-writer-e2e-runner.log | 1346 | c58e7fad5f50bc19f4b17ac62f5ccef4152e6ca072f8ae01f3fba00fdce27b5a |
| RECEIPT.md | 5639 | 21d95018a3532fa7c8da7402728a4fef7c3ab4eac5e90a4c857ba948e99ad1f7 |
| recovery-anchor-e2e.log | 561 | e6f8c7731a580e248fd07c5ead6107652debb1077c25098f503420ce884f67cf |
| recovery-anchor-e2e-runner.log | 1314 | c7746fa9211a09df4c8dbb3ada320840534d8f46e54cf9158f6add00176945fc |
| red.config.mjs | 185 | 9668de7afccdb4091e543351c46bf4ee5a171f6197d69f8f2c9a34de6d3d9d11 |
| red.log | 19254 | 78c3d56ef251f531046771d77f2fe6ef743a50807c295373ec7b81cbb6fd68a0 |
| red.test.ts | 10192 | 42b69caeda5697421b74ade072b0813442bbda7ad2b81b8975053fd66b385252 |
| reserved-finalization-e2e.log | 748 | 5ea8172983f07a56f73231392c99bff92a08288a0f653e9c398f9af5e55ab50d |
| reserved-finalization-e2e-runner.log | 1690 | 1ea301525a2166bcb7388b2878ef455cc9291ea4f496634365f3ca96689cbdd2 |
| reserved-recovery-stage-e2e.log | 600 | 10b14f992899818b3373c542c2b7df460a14f35cdf9d345d91e6d62e7c07c939 |
| reserved-recovery-stage-e2e-runner.log | 1392 | 4e5fc0f4ba9c42ac4f5764a389b8a02466112d655f99a8f64b8e99995190fe64 |
| run-export-intent-browser.mjs | 2250 | d0b116e6e6aeb7d9985d50b565279f8dcbfc130bbc3be7f48547954f3e9a5048 |
| run-export-intent-integrated.mjs | 2265 | 568fafcb08542404fde414e289ec26734006074c0b629f4d626862ab4e9f4f86 |
| run-export-intent-integrated-scope.mjs | 2277 | a90708f3ce3f3a13ac2c550285dd3ce1edc7ff35ecd220dda5abbd38efdc8c36 |
| run-isolated-production.mjs | 9004 | 0d2e53595414fd9b1f8c937c68278ee92cd46f76a8cfb2ac70796a5e59362473 |
| run-neighbor-browser.mjs | 2466 | dcdac773717e8db55bdaecee79c114887a0a8db359f62c011eccabe18f73d96f |
| run-production-browser.mjs | 8348 | 4912667a0811b4cef3d7d04b0967f5f6323cf8c59b76419f6f024d15b8c96a35 |
| source-final.json | 78833 | 99d930fa0286314ff25e175e6bdd310d64f46364ae6a2ee870cef6ec66a7a374 |
| source-intake.json | 78832 | ed487068953fdf755cabaca0d5337ff421bd29ea8e236cd676232cb57cb57c61 |
| typecheck.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| unit-full.log | 119390 | c1c40820e2c72ca771c1552ab447accb177ef9dd3cf6638d9f12c332405a9de7 |
| writer-version-fence-e2e.log | 549 | e1fc2a051801e08c456f4f3bd01e6643b193c65eb3c3a0a0e71a5a8426c3a0ee |
| writer-version-fence-e2e-runner.log | 1290 | 68b5649ada43eba016a17e8f9bf5dfe245924fed59e65d5eabf9ec7909655078 |
