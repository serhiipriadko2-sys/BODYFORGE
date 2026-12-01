# BF-102 - Recovery anchor generation binding

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and whole-game release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD: 3941ea8d8e2f90cd14290201d7a16056059f425a
Evidence: .bodyforge-qa/bf102-anchor-lineage-check-20261201/
Predecessor: docs/audits/BF_102_RECOVERY_ANCHOR_PRESENCE_20261201/RECEIPT.md

## Decision and scope

The canonical anchor parser accepted a record whose revision generation differed from the retirement marker's staged generation. This affected sealed, revoked and reserved records and allowed planning revocation of a foreign-generation record. The original source failed four of seven dedicated checks. Add the generation equality guard at the common parsing boundary; keep the format and all wallet operations unchanged. The guard rejects structurally canonical but lineage-inconsistent records, not just malformed JSON.

Waited for the preceding parallel QA source/artifact freeze to finish. All 578 prior source hashes matched. Applied the tested patch to the actual workspace, added the permanent regression file, retained the exact preimage. Git applied CRLF to the existing file; restored the already verified LF candidate, preserving a one-line semantic diff. A PowerShell manifest-row update encountered a property assignment error; rebuilt the manifest from the verified prior manifest and exact new file hashes before full QA. No user-data access, new dependency, schema, balance, permission, native or deployment change.

| File | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profileRecoveryAnchor.ts | 59112792efecf2112ea2d026ddf4a256dc17a07b8f86de86940509922d818a7f | 29756fee3fea95cc16bb77137825a3a4a728948fedeee1e9deed5ddc1aa83d38 | 7898 |
| src/lib/profileRecoveryAnchorLineage.test.ts | NEW | 665e987d6fa3fc1d1bd84ce637ed9f4f4364adf3e340d12b2a1ed556c603d86c | 1747 |

Rollback only the two exact scoped changes, after checking both current hashes: restore profileRecoveryAnchor.ts.before and remove the new test file if rollback is explicitly selected. Never reset or clean the worktree. The rollback restores the identified validation defect. No actual user database was opened or mutated.

## Verification

- RED original: 4 failed / 3 passed, exit 1. Candidate GREEN: 11/11 across new and original tests; strict candidate TypeScript noEmit exit 0.
- Integrated focused: 6 files, 37 passed; exit 0.
- Full: npm.cmd test -- --maxWorkers=1 --no-file-parallelism --reporter=default --no-color: 181 files, 1727 passed, 1 skipped, 0 failed; 171.84 seconds; exit 0.
- npm.cmd run build exit 0; existing large chunk warning (Avatar3D 845.34 kB minified). npm.cmd run qa:bundle exit 0: entry 367602 bytes, gzip 113210 per bundle script, camera chunk 154285; reduction 26.0% relative to 496761-byte historical entry baseline. This build's production manifest is identical to predecessor; no reduction attributed to the parser patch. npm notices appeared on stderr as PowerShell NativeCommandError, actual build/bundle exit and PASS markers checked.
- Git diff --check exit 0; scoped preimage diff 1 insertion/1 deletion, original LF retained. New permanent test added. 579-path manifest and git tracked/untracked inventory agree. All listed hashes verified after full unit, build/bundle and browser QA.
- Actual Chrome source-module QA: 76 assertions, exit 0. Real IndexedDB in a disposable profile, including seal/revoke CAS, strict abort, stale-file refusal, target deletion, reservation and corruption. All three canonical foreign-generation states refused as invalid records; raw foreign bytes preserved, revocation refused, target remained absent. Owned cleanup PASS and owned dev server closed. Not an end-to-end recovery authority or writer-fence test.
- Exact-byte production preview: 95-file dist, actual root and entry readback; official same-origin cutover 318 assertions, exit 0; anchor presence probe 120 assertions, exit 0. Both compiled cutover inventories match. All owned Chrome profiles cleaned, three owned servers per runner closed. Source/artifact freeze PASS. No physical camera/device tested. The browser cases overlap and are not independent samples or field accuracy statistics.
- VS Code window title observed: profileRecoveryAnchor.ts - BODYFORGE - Visual Studio Code.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| Distribution canonical manifest | 95 | 36173136 | a6f21a6728af82cbd1920d23b670542e092e4665cb7968ed678faa5c4001454d |
| Compiled cutover canonical manifest | 82 | 36101355 | 29e30b6792e4f565ac287edaf177225bb9ba4787305a7c1caca40ead66fcb324 |
| Production entry assets/index-CMXTcBQm.js | 1 | 367602 | d139dab60fb0b3015139ead9ae9600beeedcc99f8fcaa583f2caa02be2366d30 |

## Boundaries and next gate

The parser correction is complete within its scope. The previous stale legacy-only renderer counterexample, old-binary-incompatible durable writer/version fence, revoke-before-every-write integration and explicit reserved-generation restoration are still open. No automatic owner migration or recovery, no actual user wallet data, no APK, no commit/push/deploy, no field or commercial-release claim. The W3C IndexedDB specification supports strict transactions and version fencing but does not prove cross-database atomicity or prevent arbitrary old clients or whole-origin eviction. Next: prove a version transition/old writer refusal in isolated V3 storage before wiring recovery into the actual wallet.

Reference: https://www.w3.org/TR/IndexedDB-3/ (database opening/versionchange, transaction durability and completion).

## Evidence inventory

| File | Bytes | SHA-256 |
|---|---:|---|
| profileRecoveryAnchor.ts.before | 7834 | 59112792efecf2112ea2d026ddf4a256dc17a07b8f86de86940509922d818a7f |
| anchor-lineage.patch | 2302 | c6e86b819ff1d3f811c65a64d622e0abfa0e484f3176087c407effafc50a06ad |
| red.log | 16400 | 769db1926417c0b31ba231903d8c178f9db0fe7650b8f7eaa931ae1bc3ced8ab |
| all-candidate.log | 754 | 98d4a67e024fbd0f71422ca1b54385a3181397fd9d39de7bf533b196f80897a8 |
| integrated-focused.log | 1086 | b958cdaa851e3e80fa2de11ac0e64a9861b1c3b7281e47627faa827f29edf1be |
| integrated-full.log | 115080 | 9c292fe48598f87254a7a1af9e49869070a7a6558490eee2e290010941412344 |
| integrated-build.log | 9352 | 73afa651f6bbd9a2ec9f5ea70330bf22b46cd39be94560a27b0baae03ed0ddec |
| integrated-bundle.log | 1436 | 459b70c330c69f1154335752b40984dd0dd6e99da10384dc8f400ffdc7336bb0 |
| integrated-source.json | 76430 | ca68ce2a9ced5d4ca18d0af71939bd28bb5c20e6f78e3b681ed95beb61c3ad94 |
| lineage-browser.mjs | 16426 | 01dca299f6f862160ae5bbf1555f007ccb2bc33b046ed79127515b9465c3459f |
| run-lineage-browser.mjs | 2141 | a7af3eca508cf25a38a09754f7505305fbd3a323634364b0a1338ed142f65aca |
| lineage-browser.log | 598 | e1b071e5f19daf4b398345d1d91486655558b657a0f9ade40844360481eb8aa4 |
| lineage-browser-runner.log | 1488 | da0c46d4bf9d5b5c6181b6c17e7486db40aa73c2e14ffaff10e41a17f9590e61 |
| run-production-browser.mjs | 8298 | 93e97b65536e9193f14b9a5e6fe82103951954d29f8e72438f494dc89d430266 |
| anchor-presence-browser.mjs | 29692 | 11f46aca45a3ffb80de79f34717f8b52252c52180d7eba288b015f41298ba194 |
| production-browser-runner.log | 1140 | f91b4c304774d8956567cb01844422e27797ff5043c3b3f63c670d7381ab7943 |
| cutover-green.log | 2052 | a49f0f7507bbe977fa62306ce4655906bafd2b1a74522ade20e7c0dbafc71e4c |
| anchor-presence-green.log | 1097 | cfe8a799121796dad8cd20807fa3cf1739e1394873e760b9ee7f3a2abae0a220 |
| dist-manifest.json | 12608 | a6f21a6728af82cbd1920d23b670542e092e4665cb7968ed678faa5c4001454d |
| cutover-manifest.json | 10883 | 29e30b6792e4f565ac287edaf177225bb9ba4787305a7c1caca40ead66fcb324 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
