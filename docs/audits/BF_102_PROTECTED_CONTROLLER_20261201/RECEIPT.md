# BF-102 - Protected gameplay admission and controller integration

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and overall product release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD observed: 3941ea8d8e2f90cd14290201d7a16056059f425a
ADR: ADR_PROTECTED_CONTROLLER.md
Evidence: .bodyforge-qa/bf102-protected-controller-20261201/

## Implementation

- Introduce the narrow ProfileTransactionPort capability, exposing read, transact, databaseName and allowFreshRecovery, without initialization. Bound workout operations, the transactional controller and its React adapter now depend on the narrow port.
- The protected writer issues a separate frozen gameplay port for the exact inspection-store instance, held in a private WeakMap. The controller resolves this port at construction. Ordinary candidate stores retain their existing behavior.
- Gameplay reads observe the version-two wallet and corresponding recovery anchor under the existing exclusive profile lock. A missing, corrupt, reserved, wrong-lineage, future-revision or stale sealed anchor blocks readiness; absent wallets are not recreated. Older revoked checkpoints remain admissible according to the existing protected mutation protocol. Inspection/export reads remain distinct from gameplay admission.
- All mutations use the existing protected writer and revoke-before-write CAS. Controller/session calls do not wrap transact in another acquisition of the same exclusive Web Lock. Existing transaction/readback semantics remain intact.

The prior 584-file source inventory was matched before editing. Five existing files changed, two tests were added and all other 579 prior source paths were preserved. No package scripts, dependencies, production route selection, asset files, owner data or deployment configuration were changed.

| Source | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profileTransactionStore.ts | 2279871ef5df12e315c782dd5eefd31aa426c1c2e66688300f8fdf6391afc6c3 | 6db29878c414d622c93f2efcbb9916f03c1e60ca7167b53a7f87b13d05699ab7 | 11170 |
| src/lib/profileTransactionSession.ts | 0ad56b3ee3b32cadc01232325a5277a3b1e8a7bd4b4133722a1a549c69ceaf58 | 0b081c81539479ddf6f8f6f0e773d85889213ad7187ab76eee82f614b6792593 | 12647 |
| src/lib/profileTransactionController.ts | 9bc7057c59489b628fda5201ced9c521b2c0af3a20d1f5a81f934e012068ff82 | a839c4ac4d77db4cf198ae58b8b82e0f2b7d28eab92301e697668207a45e6e17 | 14087 |
| src/hooks/useTransactionalProfileStorage.ts | a59c457c4857582ff53a17b66f20bdec6d11784edba1aa3b04070a56a452dd79 | 94190fa564d2b22aa3a7bb8b3604660c7af053eed47ff3f695f63015830d4983 | 1798 |
| src/lib/profileRecoveryAnchorStore.ts | 37160d77c2b5ff197e6e1cc32d92173028373dd8d18b269b3839c52ae0f07ead | faab177ce29ebfd4b091911ebea2df3748970699c948ef2911ae0f92f2cb8614 | 18178 |
| src/lib/profileProtectedController.test.ts | NEW | 99d756367435a7c298e2adc1363c993abd249908ef43cb74a4ba4eb3ff909e73 | 3959 |
| qa/protected-controller-e2e.mjs | NEW | 8af73fea05beb9adebd2fc057266dfc3a933e18aacb8243952a3d09a55e949a7 | 21644 |
| ADR_PROTECTED_CONTROLLER.md | NEW | 40a74cfb4a584baf508c57016bc0825a918863a1f496935167644e84f84f7fcf | 4963 |

Rollback only the five saved .before source preimages and the two exact new test files after hash verification and explicit rollback selection. Never reset/clean the existing worktree or downgrade/delete an owner's database.

## Verification

- TypeScript project check: exit 0. Empty typecheck.log records no diagnostics. Permanent focused regression: 74/74 tests across nine files, exit 0, including five new admission tests.
- Permanent controller browser: 90 assertions PASS, exit 0, actual controller, IndexedDB and Web Locks in disposable same-origin Chrome tabs. Version-one and missing-anchor refusal, explicit admission after sealing, one winning same-revision preparation, exact ticket parking, actual settlement transaction abort, durable pending result and immutable preparation baseline retained, independent reopened controller settles once, original controller resolves paid receipt, duplicate replay leaves wallet unchanged, stale sealed/reserved/corrupt/missing-anchor refusal, absent wallet never recreated. No held or queued profile lock after hydration/prepare/settlement. No forbidden legacy, camera or worker access. All owned browser/server cleanup verified. The concurrent preparation assertion applies to competing requests with the same revision, not a blanket prohibition of multiple valid preparations.
- Prior protected writer: 123 assertions PASS; writer-version fence: 80; original anchor protocol: 59. Actual IndexedDB; disposable Chrome; owned browser/server cleanup PASS.
- Full: npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 184/184 files, 1744 passed, 1 skipped, 0 failed, 170.66 seconds; exit 0.
- npm.cmd run build : exit 0. Existing >500 kB chunk warning remains.
- npm.cmd run qa:bundle : exit 0. Entry 367602 bytes, gzip 113210, camera chunk 154285. Entry reduction 26.0% relative to historical baseline of 496761 bytes, not a reduction attributed to this patch.
- Production regression: compiled same-origin cutover 318 assertions PASS; independent anchor presence 120 assertions PASS. Both compiled cutover manifests identical. Owned Chrome/server cleanup PASS. Six browser scenarios in this batch: 790 assertions total, not 790 independent tests. All are local synthetic/browser checks, not owner-profile or field deployment validation.
- Source and artifact freezes PASS. Final independent inventory: all 586 listed source paths and exact hashes match source-before.json. git diff --check exit 0. No active QA process remained at final observation.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| Distribution canonical manifest | 95 | 36173305 | 456ae47bf988e02fa2cc7571bebf0b7882bf7e82dd7840cb54871d2629ac18e8 |
| Compiled cutover canonical manifest | 82 | 36101477 | 15fab242263c882fecde6e1fe386f3e18fdf41043df759dd36439b669f24d0e6 |
| Production entry assets/index-B-e9sr7j.js | 1 | 367602 | 18a70845d2186697789284c1ee24b38231e9475b1450dbc347a8ba677b09a976 |

Compiled cutover entry assets/legacy-cutover-CK6ixZc-.js. Local offline-shell worker fixture: 94 entries, 36118918 bytes, SHA-256 67390b34f53b0a81854354de69ee0e25252dedb1210f106dd2dc1884bb73c1f6.

## Limits and next step

No owner wallet transition, restore, deletion, activation, APK, commit/push or release publication. The production main/cutover routes still block independent recovery anchor presence. The protected controller tests exercise real controller methods, not a production route for protected gameplay. The gameplay port observes the supplied binding, not live retirement marker and service-worker inventory. This is a cooperating same-origin protocol, not a security boundary against arbitrary raw database mutation. It does not claim cross-database atomicity or permanence of an observed read. Physical phone and physical camera were not tested.

Next: reserved-generation restoration and activation with exact immutable evidence, failure/resume/readback handling and generation-specific authority; only then live retirement/worker admission and UI activation. Historical legacy-only clients and overall commercial release remain unresolved. BF-102 remains OPEN.

Sources: W3C Web Locks API (https://www.w3.org/TR/web-locks/), exclusive lock lifetime and callback settlement; W3C Indexed Database API 3.0 (https://www.w3.org/TR/IndexedDB-3/), transaction scope and durability. These specifications support the cooperating protocol; they are not a proof of product correctness.

## Evidence inventory

Relative to the evidence directory above; all hashes over exact file bytes. The single empty typecheck diagnostic log is expected.


| File | Bytes | SHA-256 |
|---|---:|---|
| anchor-presence-green.log | 1097 | 1e708520fdba818f5cad60f3e0ac4d5f67096668b651bde3713bea6ef0c09ff2 |
| anchor-regression.log | 561 | a447f699a716b301ab8e0db6befe9ca1877da2dda4ab5d199285bc5cabe90af0 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9432 | 2bc57dc25d5dbd35b242dd65d7bad60c5fcb1fb44fb182d01107cd2b9c5d1480 |
| bundle.log | 1438 | 27694af132880011188719705c2c672eba3ff8a5b1a9367c99edc4cd78127df4 |
| controller-browser.log | 520 | 6d2c6572c278ab4a0ee6abc8b4e0a0bed195aff9605986c193364d89472be1d4 |
| cutover-green.log | 2052 | 584dd985de27e743e58e384d75e8c8051d025dcb26ed010dc970368c6027bfb8 |
| cutover-manifest.json | 10883 | 15fab242263c882fecde6e1fe386f3e18fdf41043df759dd36439b669f24d0e6 |
| dist-manifest.json | 12608 | 456ae47bf988e02fa2cc7571bebf0b7882bf7e82dd7840cb54871d2629ac18e8 |
| profileRecoveryAnchorStore.ts.before | 16691 | 37160d77c2b5ff197e6e1cc32d92173028373dd8d18b269b3839c52ae0f07ead |
| profileTransactionController.ts.before | 13802 | 9bc7057c59489b628fda5201ced9c521b2c0af3a20d1f5a81f934e012068ff82 |
| profileTransactionSession.ts.before | 12659 | 0ad56b3ee3b32cadc01232325a5277a3b1e8a7bd4b4133722a1a549c69ceaf58 |
| profileTransactionStore.ts.before | 10976 | 2279871ef5df12e315c782dd5eefd31aa426c1c2e66688300f8fdf6391afc6c3 |
| protected-writer-regression.log | 577 | 6770456df9ab9fdee7cb57d08a88ed5054730605400e84285a2929a2dd4e1bfe |
| qa-status.txt | 83 | a62392d2e6fd923fbb36b989e3ea6e17f6f5c10d542e085fd9e81644b0bac203 |
| run-controller-browser.mjs | 2386 | 0480b2ce5ce91c97dca01f781bbf803c8b076d1fee65760f50741e8b5ba249ba |
| run-production-browser.mjs | 8349 | 5bfb05cf52fe309da694e9933e1b03ba280ce9a8cd90a1c4d8683b10d05cc7c1 |
| source-before.json | 77388 | 415d6ef6d373785188776cf28d960b91f0ee06fd09801db74e115ced2b9f09d6 |
| typecheck.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| unit-full.log | 146308 | b3a25d8b71035f369e13076303afc5e73671d301925d06dbae40cf252b368dd7 |
| unit-green.log | 4954 | ef5b898325786eb4634f877bf48e76b19006d4e6bc213c86c7fd4dd49be85a2c |
| useTransactionalProfileStorage.ts.before | 1802 | a59c457c4857582ff53a17b66f20bdec6d11784edba1aa3b04070a56a452dd79 |
| writer-fence-regression.log | 549 | 9b176d61e6105cd16b588a254cec34a5636d80881bd3de886cce91d94042ddae |
