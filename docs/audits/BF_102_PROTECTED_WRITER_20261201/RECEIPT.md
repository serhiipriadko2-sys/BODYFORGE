# BF-102 - Protected version-two writer and checkpoint coordination

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and overall product release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD observed: 3941ea8d8e2f90cd14290201d7a16056059f425a
ADR: ADR_PROTECTED_WRITER.md
Evidence: .bodyforge-qa/bf102-protected-writer-20261201/

## Implementation

- Reuse the partition and packed engines at explicit database version two for the existing cutover namespace. Refuse creation and implicit upgrade from the protected path. Keep the physical writer private and runtime-brand it against the factory. The exposed protected interface has only read, transact and sealRecovery, plus databaseName and allowFreshRecovery=false.
- Coordinate actual version-two wallet operations and the independent version-two anchor under PROFILE_WRITE_LOCK. A new anchor and its initial exact seal are created in a single upgrade transaction. A surviving historical version-one anchor is not implicitly upgraded or accepted. Empty/corrupt existing version-two anchor records block mutation.
- Read the exact bound active wallet and expected revision. Revoke a sealed checkpoint with strict CAS and independently read back the revoked record before invoking a wallet callback. A failed, rejected, no-op or unknown wallet operation does not resurrect a revoked checkpoint. The existing packed transaction still compares exact physical state. A later successful revision may seal a fresh checkpoint; an exact seal retry is independently verified.
- Existing wallet and journal operations accept only the required narrow write interface. Protected reads and candidate commits reject an empty wallet; fresh reset is disabled. Browser regression uses actual save, epoch-bound prepare, stage and settlement operations, not a surrogate reward formula.

The preceding 582-file source manifest was independently checked. Three existing files changed, two tests were added, and all 579 other previous files were preserved. No dependencies, production routes, asset files, package scripts, owner data or deployment configuration were changed.

| Source | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profilePartitionStore.ts | 59cdeb7d66a05c81606439d0645563a65945df262753fbafc9438b2179c71eec | 72aa1fb27d876d76d917da9f5ac25230ce517d98ced6c6cb057df212eede7898 | 12549 |
| src/lib/profileRecoveryAnchorStore.ts | c8cecf73cacc632bb45d62dee898f1fad7ed2f833a3b9db930fe01ce2dec6dba | 37160d77c2b5ff197e6e1cc32d92173028373dd8d18b269b3839c52ae0f07ead | 16691 |
| src/lib/profileTransactionOperations.ts | 7b122437d7283b505ee9ecceb74d14c964c43f25448d80f15d5f7344e5137591 | b0e1e1dced81b069f15a99f1ae2f5c141135ec8449125c979a58a6c3d5764b7c | 11492 |
| src/lib/profileProtectedWriter.test.ts | NEW | cd32e48ed4d67401006b1bc241f704831028bf024a25fbe05d15df9aea1b25a9 | 4545 |
| qa/protected-writer-e2e.mjs | NEW | 51316a19294180e5e2b78501a17db7fd057d5fdbe663f45fd597392a1c2bebff | 26356 |
| ADR_PROTECTED_WRITER.md | NEW | 2495cdbe40213af488e83d8fc2c0f301e1abc033ade0913700ef940c6c813df9 | 5677 |

Rollback only the three saved .before source preimages and the two exact new test files after hash verification and explicit rollback selection. Never reset/clean the existing worktree or downgrade/delete an owner's database.

## Verification

- Two TypeScript checks: exit 0; empty logs indicate no diagnostics. Permanent focused regression: 55/55 tests across seven files, exit 0. Six new admission tests.
- Permanent protected writer browser: 123 assertions PASS, exit 0. Real IndexedDB and Web Locks, disposable synthetic Chrome profile. Actual historical wallet and anchor adapters refused; historical issued anchor plan refused; atomic anchor creation abort leaves no empty database; strict revocation abort prevents draft callback; durable revocation completes before callback; failed wallet callback keeps anchor revoked; exact save race; epoch-bound training stages and settles once; actual failed wallet transaction retains pending result; stale and empty-state mutations refused; corrupt anchor bytes and surviving anchor preserved; lost wallet never recreated. No real user data accessed.
- First browser attempt returned a correct epoch-mismatch refusal for an incorrectly constructed fixture. Replaced the manually constructed session identifier with the actual epoch-bound prepare operation; settlement expectations were not weakened. Original fixture and negative log retained. An intermediate PowerShell JSON serialization wrapped the manifest array in an object; the runner refused before opening a browser. Rebuilt the manifest from checked source bytes. source-verified.json is the authoritative 584-row QA inventory; source-final.json and its runner are failed intermediate evidence only.
- Previous writer-version fence: 80 assertions PASS; original recovery-anchor protocol: 59 assertions PASS. Both use actual IndexedDB and disposable Chrome. All owned browser/server cleanup verified.
- Full: npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 183/183 files, 1739 passed, 1 skipped, 0 failed, 172.63 seconds, exit 0.
- npm.cmd run build : exit 0. Existing >500 kB chunk warning remains.
- npm.cmd run qa:bundle : exit 0. Entry 367602 bytes, gzip 113214, camera chunk 154285; reduction 26.0% relative to historical entry baseline of 496761 bytes, not a reduction attributed to this patch.
- Production regression: compiled same-origin cutover 318 assertions PASS; independent anchor presence 120 assertions PASS. Both compiled cutover artifacts byte-identical. Owned Chrome/server cleanup PASS. No physical camera. These are local synthetic/browser checks, not field deployment validation.
- Source and artifact freezes PASS. Final independent inventory: all 584 listed source paths and hashes match source-verified.json. git diff --check exit 0. No active QA process remained at final observation.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| Distribution canonical manifest | 95 | 36173247 | a564fe7e72aa50e36fc9ec1148d8ad9902f44c57033e44c6835caf4a60a1e940 |
| Compiled cutover canonical manifest | 82 | 36101422 | f8a72929f403f800d296e6f6fcd7499620225c9aeb85687673428a13b938284e |
| Production entry assets/index-ChnzRqk5.js | 1 | 367602 | c8bd4d6ffad13378b917cb5832f0baa65447a4d35a7cba7d4c548826e92c841f |

Compiled cutover entry assets/legacy-cutover-10T8iLRm.js. Local shell worker fixture: 94 entries, 36118860 bytes, SHA-256 1e62d35b72f595c091e046179f83b78756e0731cdad2c57baae3f367316d7491. New protected module is not connected to production route selection. Full training model runtime and physical phone were not tested.

## Limits and next step

No owner wallet transition, restore, deletion, activation, APK, commit/push or release publication. The version-two anchor birth uses an atomic browser-controlled upgrade transaction; strict durability is requested and checked for normal writes but is not a proof of device-failure persistence. This is a cooperative same-origin protocol, not protection against arbitrary raw database mutation. Version-one anchors deliberately block the protected writer pending an explicit reviewed transition. Legacy-only stale-renderer writes remain unresolved. Production admission needs live retirement and worker checks, all bound-workout/controller operations routed through the protected coordinator without nested locks, and explicit reserved-generation restoration/activation with verified exact readback and crash/abort handling. BF-102 remains OPEN.

Source: W3C Indexed Database API 3.0 (https://www.w3.org/TR/IndexedDB-3/), transaction scheduling, versionchange and durability. The protocol is a conservative two-step cross-database design; there is no claim of a single atomic transaction spanning two databases.

## Evidence inventory

Relative to the evidence directory above; all hashes over exact file bytes. The two empty typecheck diagnostic logs are expected; the failed intermediate manifest and runner are retained for traceability and are not accepted as verification inputs.

| File | Bytes | SHA-256 |
|---|---:|---|
| anchor-presence-green.log | 1097 | cbecf570f4fad46d5a14c82d9325d50fe61b9dcf18bf4eb2ada0f1f8410f03a0 |
| anchor-regression.log | 561 | b27dcf95f539fc356fe7d4d222d8fefa007d1c0d73cbba5e65213e4aec02626f |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9432 | dd3be607df7e121acee805b674978eb9071670d1e053c3ff7fcc17c518ffd18f |
| bundle.log | 1438 | 6222c02cb20295c51ab41bfe2115560d9b0e19d28f980bab3fc3cc09e6c4cda9 |
| cutover-green.log | 2052 | 33f364df5e593f8c85e545a14fbbbe4a7cea145eb3fcb530b312d5cc1b3ecb97 |
| cutover-manifest.json | 10883 | f8a72929f403f800d296e6f6fcd7499620225c9aeb85687673428a13b938284e |
| dist-manifest.json | 12608 | a564fe7e72aa50e36fc9ec1148d8ad9902f44c57033e44c6835caf4a60a1e940 |
| profilePartitionStore.ts.before | 11111 | 59cdeb7d66a05c81606439d0645563a65945df262753fbafc9438b2179c71eec |
| profileRecoveryAnchorStore.ts.before | 6417 | c8cecf73cacc632bb45d62dee898f1fad7ed2f833a3b9db930fe01ce2dec6dba |
| profileTransactionOperations.ts.before | 11379 | 7b122437d7283b505ee9ecceb74d14c964c43f25448d80f15d5f7344e5137591 |
| protected-browser.log | 582 | ee54bd6507fc937d4e45e0bf433125915e735a74b535be4097e77dbbd403b63b |
| protected-browser-verified.log | 577 | 39f5aa00cb450580012b23763cf7a965e37c88595cb02ddf44a08f6b72102cee |
| protected-writer-e2e.mjs.before-epoch-fix | 26026 | eb0c9d3474fbdb6d71acbfca37e2b901696dfbfede5c0bfdd268054c5ad3115d |
| qa-status.txt | 83 | a62392d2e6fd923fbb36b989e3ea6e17f6f5c10d542e085fd9e81644b0bac203 |
| run-production-browser.mjs | 8351 | 986a91e7c8ed841633e25741cc4d9e996379f66eba50afbbc18fe9f185828ee4 |
| run-protected-browser.mjs | 2350 | 64b5fb4b70e3c5d3d7f19a416186007d4cc6b3008dda049809920e9328002bc7 |
| run-protected-browser-final.mjs | 2349 | 4e91b5c244dbffa034c0cca8b25a409c7f5bae62fc1ca9f7732c794fa0b34e26 |
| run-protected-browser-verified.mjs | 2352 | 229f5d32da03fd754ece6bd094a484c24000710df333554f597ed7d6cc3f6f0d |
| source-before.json | 77112 | 627f23de106087f050177796c92aa02fbeebc66353e94b682bb3789884bfea78 |
| source-final.json | 77134 | a7fd19656c6a33c589d7ba0f7ccdb53331d9146e4a83796a4b377089754cba6e |
| source-verified.json | 77112 | 236431052d823fdbd6df77850c1b5cce0f9a4d40323d2cc767b82f48aae25f85 |
| typecheck.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| typecheck-refined.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| unit-full.log | 146480 | e84a1beac2f40ff08eec6b5c9cffb1f380e4722669da141513b2739edfa8ec21 |
| unit-green.log | 4302 | f4eeba4c4f37ad892b5d775481c9a06e5260077a75105392f889b08a17d48117 |
| writer-fence-regression.log | 549 | e168578766962bb2b891fe703726f23f3ba30752aabbc5997dd4928aa148b65c |
