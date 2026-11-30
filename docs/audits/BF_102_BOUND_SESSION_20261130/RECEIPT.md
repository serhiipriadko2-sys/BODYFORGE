# BF-102 - prepared session binding and transactional application surface
Date: 2026-11-30.
Status: IMPLEMENTED_LOCAL / CANDIDATE_UI_E2E_PASS / SERIAL_UNIT_BUILD_PASS / PRODUCTION_ROUTING_BLOCKED / NOT_RELEASED.
Basis: previous BF_102_TRANSACTIONAL_PROFILE_20261130/RECEIPT.md and ADR_CANDIDATE.md.
Workspace: E:\github\BODYFORGE. No commit, push, deployment, actual owner profile migration, native packaging or physical-phone test.

## Change and scope
- Bind completion to an exact persisted preparation receipt (profile identity, session, mode, exercise, floor, epoch, original baseline); create before camera, consume atomically with immutable result stage. A stale wallet proposal is rejected. Independent identity-bound result staging may re-read and retry up to three CAS conflicts, not unknown commit outcomes. Reject forged/mismatched preparation and preserve original baseline. Only explicitly abandoned, never-staged preparation may be removed.
- Add an async UI controller with authoritative readback and separate foreground/completion paths. Bind the real AppView to the candidate through explicit dependency injection in QA; preserve the ordinary legacy App entry. BroadcastChannel is an invalidation hint, not write authority. Candidate activity/history and evidence export use the same read snapshot; old backup/import/replacement UI is not offered in candidate mode. Export is evidence only, complete=false, not a restorable backup.
- Extend real disposable Chrome QA: competing tabs, daily claim, upgrade, stale conflict/reload, exact Blob export, persisted preparation, synthetic tower, two actual IndexedDB aborts, retry, history, independent reopen, no legacy profile access, no physical camera and no service worker registration in candidate. Strengthen typed release report to require all 14 fields and 462 checks; existing production multitab gate remains mandatory.
- No reward rate changes, no dependency install, no lockfile edits. Synthetic browser profiles only.

## Gates
| Gate | Result |
|---|---|
| Session/snapshot/migration focused tests | 22/22 pass; 9 new session tests |
| TypeScript | PASS; final build exit 0 |
| Candidate real Chrome | 462 checks; 30 competing pairs and 30 stale rejections; 1 owned browser, cleanup verified, no remaining owned processes; exit 0 |
| Shared AppView | Daily reward, purchase, conflict/reload and exact evidence export PASS |
| Synthetic tower | 20-rep fixture; 0 XP/100 coins/0 workouts before and after each of 2 actual settlement aborts; original staged; retry 185 XP/165 coins/1 workout; reopened unchanged; activity indexed from authoritative receipt |
| Typed release diagnostics | 26/26, including negative proof cases; actual candidate log independently accepted |
| Default parallel npm test | 1615 pass, 2 fail (5000 ms timeouts in regionalFoundationDetail.test.ts and regionalFoundationLipRepair.test.ts), 1 skip; no source change between runs |
| Release-style sequential Vitest | 166 files; 1617 pass, 0 fail, 1 skip; 157.09 s; exit 0; same timeouts; no test disabled |
| Vite production build | PASS; index-ByNZhSjE.js |
| Bundle gate | 396796 B entry, 122161 B reported gzip, 154276 B camera chunk, 20.1% reduction vs 496761 B baseline |
| Production preview privacy | 17/17; HTTP 403 + no-store; app HTTP 200 |
| Production preview finish-save | 49 assertions, 3 cases, exit 0; entry/pose pinned; owned cleanup verified |
| Source integrity | 525 git-visible scoped paths before/after identical; two previously recorded ignored review PNGs separately verified unchanged; all 20 batch paths accounted for (12 changed, 8 new); all 12 preimages match previous verified source hashes |
| Distribution integrity | 83 files, 36059497 bytes, no private workspace path; manifest readback checked |
| git diff --check | PASS; existing LF/CRLF warnings only |
| Full release runner / live product cross-tab issue | NOT RUN as full release; P0 remains OPEN |

Two early synthetic-workout QA runs reached settlement but failed at the history query due to invalid CSS selector and then JS escaping. Corrected the test expression, reran the entire candidate gate with all original assertions intact. Failed logs retained. Parallel test timeouts are not counted as passes; release-style serial run passed. Existing 845 kB Avatar3D chunk warning remains. No claim that every possible error is excluded.

## Remaining production gates
- Scale the bounded single-record candidate before production. It retains full baseline raw data per result and currently caps the snapshot at 16 Mi UTF-16 code units; evaluate partitioned records, exact retained originals and long-history cost. Add safe management of orphaned preparations (32 open limit) after reload without deleting a staged result or another active tab's ticket.
- Implement complete import/backup/reverse migration and interrupted cutover recovery; candidate evidence is not an importable backup. Bind remaining replacement, backup inspector, quarantine and recovery consumers to the same authority. Review chart behavior under projected recovery-required independently of the raw profile status.
- Prove old PWA/installed/tab writers cannot create a divergent authority; versioned activation must fail closed instead of returning to stale legacy storage. Real owner migration requires explicit safe scope and verified recovery. Until then normal app remains legacy and its previously reproduced stale-read overwrite is NOT repaired. Use one tab as temporary risk reduction only.
- Exercise all required full release gates, including the production-route multitab regression, large-history/quota, recovery/import/reset, process interruption, and all exercise modes; physical-phone field validation separately. No production readiness claim.

## Rollback and integrity
Before restoring any file, compare current hash against After below. Use the exact basename.before from .bodyforge-qa/bf102-bound-session-20261130 for modified files; for new files remove only with scope and exact hash confirmation. Do not reset or clean unrelated work. This is code rollback only; no real-data cutover has occurred.

| Source | Before SHA256 | After SHA256 | Bytes |
|---|---|---|---:|
| qa/profile-transaction-app-entry.tsx | NEW | 7697535264c3eaec123dc1808a2d35e6b6ace41549f1a124a6a1eaa36237092f | 896 |
| qa/profile-transaction-e2e.mjs | 22a86aa1d78b2fabb23cc56eee7c87e66b10452260aeb73265a1643574433e39 | 88d06722acc2786457d2e351e40979c2625f5c12c388666a1f661a84611ab4e6 | 40820 |
| qa/release-gate-diagnostics.mjs | 1a6312e5d55054b6fa048f409ec036effbb565e98541a945cfcfd41538e20939 | 5e4568de0a9092d29176195cb8a874c99349f16e93c490b7860609e31bbac4f9 | 15617 |
| qa/release-gate-diagnostics.test.mjs | 688983cd8b8d202b4d1a75aaaff75a91757de1457161b16054cf99e13f4574f5 | 42ebe23d8ee7857e696423b117ca420c2b28ad075e358c5775e81f2528a83142 | 21862 |
| src/App.tsx | 5dbf995bf10f657a2d4b03c4e632459552a775b764ed90a7709cf00e6f3be132 | 4f705ca04e326d43ec7309caae303551944322a307864aced9ae13bc8f75b9e1 | 82130 |
| src/components/ProgressPulseBoard.tsx | afc5853d2ee464c88f47137481f250e67a99ce577138fce074a057c718d151a6 | 04ca2de9384fa690ef96691b2d7b2566df2f725ff367aa259b433f6dc9859d6e | 20710 |
| src/components/RecoveryExportButton.tsx | 03c74afa0f5431bbe59c552b67779000d6794191383e2490254c2c6fb8bcf86e | 6651472a762767ad16c9849d5f9f053eb6650af14d44793a8b5813b4c874eed5 | 3265 |
| src/components/SettingsFaq.tsx | 0103a7fcfea6fcda03630c5fb9d2e1e64609726c0c2d9129e0b4325911bfa9d0 | 269c42f0c2e543346485cc3ce8a2b26d5153ef1cd8e3d766be6bc5a49ae40c56 | 9202 |
| src/components/StorageRecovery.tsx | 5061db17b38a13feb81d04c53fdab383e2df784d6f2e699ef8b6d3913954a9d0 | 65b3628b0563a620d04456c8f58878a567276a440036b61172f57be8dc00e01f | 11742 |
| src/components/TransactionalAppCandidate.tsx | NEW | 777e443d0c711cef1e03c10edd0825dff4ea9e81a3efe3442ea576c442dcc228 | 2282 |
| src/hooks/profileSurface.ts | NEW | bd08b4a9ad19b10df111af625f7acba20fcb708b6895abc2f75adc0caaa1b393 | 959 |
| src/hooks/useTransactionalProfileStorage.ts | NEW | b009c2818b87b9eebe22a03351c2d1817189276d754b8a9aa1d0ec1383fd1802 | 1768 |
| src/lib/profileTransactionController.ts | NEW | f22995ce5b6fe956c41d5c552ac635fa78b5e14046c17575501ce06f5f1fdca4 | 12576 |
| src/lib/profileTransactionMigration.ts | 08e535c2ee37b9bab6561e07c416b08d8e507683c3dcf2b0061a3a6489105381 | 10e1bae3e3055e4aad5d5f498295c97324fa838090287fc4de0d4d7fc69f5ed3 | 9725 |
| src/lib/profileTransactionOperations.ts | a60c2ab2d1e2651ba8e71986e4310b489fd0e457bc29c8e8c2d1e66566035a42 | 3aef7ea513afd31aad84ae5bf21744dc7e5b53299a85371cce1e5acad582382a | 11006 |
| src/lib/profileTransactionSession.test.ts | NEW | 5d22d193f117792bde7480d2ecdaa9e3af4580bff7a1b8a20cb3e657a5282229 | 10078 |
| src/lib/profileTransactionSession.ts | NEW | aa8eaba6fece822fb1fb532b84e6ed022a63e3b098b392018a05b6aaf1d7c78b | 9104 |
| src/lib/profileTransactionSnapshot.ts | c083e451f757a6659d370308b7145663fe015186a6d84bc635566d7408ac9a93 | ed5af13c3347b1bf59750d5a4d1a474d64c322c4c31503e9f39fb3dee09999c4 | 3810 |
| src/lib/profileTransactionStore.ts | 919819166676ee85cdbc7434ff6ce13aa5f17db09d61e57f1970b85f7606c014 | 472387b27f9a9352632558ac4104266565aff159c6c894e1d50c08184bff589c | 10937 |
| src/lib/profileTransactionView.ts | NEW | b3ed8d8cf7ae3a4143ffab58892c023c31acde42587e63c738a3906bb6a222b9 | 4348 |

## Local evidence (.bodyforge-qa/bf102-bound-session-20261130/)
| File | Bytes | SHA256 |
|---|---:|---|
| batch-source.json | 4943 | 311cc90ff3e1c2c04f550f47171828b09868ebb117c7a67618121575a7ec97fb |
| build.log | 7438 | e468abff99c23f2022bb7a92812bd2c7f7df0c5c88c7062fa5a03580278abdd8 |
| bundle.log | 1432 | 44a836dfb88ef7fe349e1ad992b4612c156c6397f131146809a1f862eaa5eeca |
| camera-dev.stdout.log | 160 | 78090fff1bc6548178430b6054d98307a7767274bbac27bca1dbc2e8f6f5e9c5 |
| camera-dev-02.stdout.log | 160 | 746ac5c7d0b4864ec595f60d8751b01f33ddb9538cf857a05b111207afb9d379 |
| camera-dev-03.stdout.log | 160 | 2ec5ca5a93be8c5213eff8faf34b6aaebc699bb15928b7b2b218febd5cc3470c |
| dev.stdout.log | 160 | 34453480b5848128b73d66949336d3499ab9a1a16616cd86a9ec775194a0b0cc |
| dist-manifest.json | 14961 | 73ade4581e53be6edff44ddff03469ca39d22d7e901964d228a264a77d96ea6f |
| finish-save.log | 8516 | e011aa055621892ab1de76f34e135e34ba51b36dc13af6002c344272c0f8def6 |
| full-unit.log | 162562 | 8251737e38dfd8c90fb1ec7d8c6ff2974d8ce64104236e657fdde7e5ca9e0c41 |
| full-unit-serial.log | 153390 | e0444c47b87ba61c21732feb5543d5bc216c1ee5b8ff8aeb6893f463f8091252 |
| parser.log | 5190 | e9ae55ff89dc84e064f5ddc8eba36905947ee7791951c7ad3f0596d797a92b2c |
| parser-candidate-actual.log | 206 | 5e72082e66a0904fdc056f3108be53341abb3256879be252f99dec1c053f4457 |
| parser-finish-actual.log | 204 | 6423a62711b97437fcc0f158d46d43a860f335feeacc2c9723be28b6f308cde0 |
| preview.stdout.log | 78 | a190adc46de87818eb611268b3f03498d64fd5ee62f0cd63d4de86af08f34c24 |
| privacy.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| session-unit-01.log | 1172 | 20cd5738c932ffabbdd2e7e1e07da2edf8da2bcd277637c2c6bb1aa722f8129d |
| source-after.json | 94398 | 134534a2d2f2eed0c809b9b038de32f0c40a9cf828efaf331f4cfb4ec91be2ae |
| source-before.json | 94398 | 134534a2d2f2eed0c809b9b038de32f0c40a9cf828efaf331f4cfb4ec91be2ae |
| transaction-ui-camera-01.log | 3298 | 13826fe9c13bdf23ffe279372ea2050c21edab77283dd83f3f12f7f23be5db49 |
| transaction-ui-camera-02.log | 3054 | 933812a85be58e1e9a8e67f453c8a38f7b53afff2bcc28412ac294e3af90dbc1 |
| transaction-ui-camera-03.log | 2554 | 821e6c92e97b6dbda20c1b9a5c40079d5c4a324f7c75e0bbad4617e7e40f5349 |
| transaction-ui-e2e-01.log | 2228 | 60008e2466c72547bbd4d892b8dfa6252c17a1d4165569038e5f9d08fbb19c74 |

Delta: persisted session binding and real UI candidate. D: source manifests and retained test evidence. Omega: local scoped PASS, production blocked. Lambda: reopen on source drift, gate failure, unresolved migration, or old-writer conflict.
