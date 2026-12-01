# BF-102 - Independent recovery anchor presence fence

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and whole-game release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD observed: 3941ea8d8e2f90cd14290201d7a16056059f425a
Evidence: .bodyforge-qa/bf102-recovery-anchor-presence-20261201/

## Context and decision

The separate recovery-anchor protocol introduced RECOVERY_ANCHOR_DATABASE. Existing entry selection recognized only the cutover database and the legacy retirement marker. If those two were absent but the independent anchor survived, the current entry could select legacy gameplay. Existing browser cutover inventory also ignored the anchor. An empty, malformed, sealed, revoked or reserved anchor database is evidence of an unresolved authority boundary, not a restore permission. The v1 routes do not implement anchor revocation/reservation coordination and must fail closed whenever this database is observed. No record is opened, repaired, deleted or interpreted as authorization by the presence fence.

The patch recognizes anchor presence in the ordinary entry, cooperating legacy write fence, and browser cutover inventory (also used by mounted V3 gameplay). It deliberately blocks v1 gameplay even with a valid marker and target while the independent anchor exists. This conservative compatibility decision avoids creating competing authorities. Ordinary behavior without an anchor is unchanged. The shared database identifier is imported from the existing anchor module. No dependency, schema, reward, public asset, real profile, or native configuration change.

The parallel recovery-anchor batch was not attributed to this patch. Its isolated actual-IDB browser run had 59 assertions PASS, and full unit had 179 files / 1709 passed / 1 skipped. Its final unit/build source manifest was byte-identical to intake and all 577 source files were independently rechecked; no active QA was observed at write time. Its separate final RECEIPT.md was still absent at this batch's intake and final readback. Therefore no claim of its full batch closure or approval is made. Only disjoint files were changed, with exact preimages preserved.

## Source scope and rollback

| File | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profileEntryGate.ts | a8ed22a895b860921c94d265e8fc70e2540d750d35f632d5c8a7a6e6be9cc9f9 | 43dc1a2107499d20bbc28704835e09ef423a616cb293b0893773770bd798ca5f | 3684 |
| src/lib/legacyWriteFence.ts | 809ca45f1a439ddb4e734fe59202e5565f10752258496741d25d6ab8a266e835 | 8caf1c3ef5e3670e96281c1e8eb77658543233e8da3a6f33e76dcfc3a91ccb69 | 2236 |
| src/lib/profileCutoverBrowser.ts | 9c0216a7a2a8af2ec622966f35e57441d5365e530219a43e5414dda8d446827a | 6ab5bba81b489fdca517525c478a2074b91b7490a2bd0653a53f8bc80e4960d0 | 3676 |
| src/lib/recoveryAnchorPresence.test.ts | NEW | 93e926b58651236bec2da909c43540e4b4b269db4c66129a81c9abc0fa993c86 | 4693 |

Rollback only the three saved .before files if current hashes still match this receipt; remove only the newly added test if it has exactly the recorded hash and rollback is explicitly selected. Never reset/clean the worktree or modify the recovery anchor database. This patch is a protective denial; rollback restores the identified risk. The source inventory grew from 577 to 578 files; all other source hashes matched the predecessor manifest. No source drift after full unit/build/bundle/browser; final file inventory and all 578 hashes independently rechecked.

## Verification

- RED: isolated scratch test imports actual unchanged product modules. 11 cases, 10 failed and 1 ordinary control passed; exit 1. Negative cases cover anchor-only, anchor+target, missing/corrupt marker, malformed inventory, late marker-read failure, legacy writer latch, and browser cutover inventory.
- GREEN: 72/72 focused tests across six files; new permanent 11-case regression included. Exit 0.
- FULL: npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 180/180 files, 1720 passed, 1 skipped, 0 failed, 179.95 seconds; exit 0.
- npm.cmd run build: exit 0. Existing >500 kB chunk warning remains. npm.cmd run qa:bundle: exit 0. Entry 367602 bytes, gzip 113210, camera chunk 154285; 26.0% reduction relative to historical 496761-byte entry baseline, not a claim that this patch alone caused all reduction.
- Exact preimage diffs reviewed and git diff --check exit 0. An attempted scratch patch-script preparation failed at PowerShell nested here-string parsing before any write. Actual guarded patch command succeeded; all hashes verified. No product test failures after patch.
- node --check on both scratch browser scripts: exit 0. Exact-byte pinned loopback-only production preview. Official same-origin cutover E2E: 318 assertions PASS, exit 0, owned Chrome cleanup PASS, three owned servers closed.
- Independent anchor-presence E2E: 120 assertions PASS, exit 0. Real IndexedDB in a disposable browser; empty anchor-only origin creates no profile, corrupt anchor bytes preserved, already-mounted legacy claim refused with zero mutations, mounted V3 refused without revision/wallet change, deliberate deletion of synthetic target and retirement marker leaves anchor and original journal/legacy bytes intact, both fresh main and cutover refuse resurrection. The sealed-shaped test anchor is a synthetic fixture, not evidence of an authorized seal or actual restoration. No physical camera, uncaught exceptions, or worker registration in this probe. Owned Chrome cleanup PASS and all three owned servers closed.
- Browser runner exit 0. Both compiled cutover manifests identical; source and artifact freezes PASS. Browser E2E is scratch QA, not newly registered in the release pipeline.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| Distribution canonical manifest | 95 | 36173136 | a6f21a6728af82cbd1920d23b670542e092e4665cb7968ed678faa5c4001454d |
| Compiled cutover canonical manifest | 82 | 36101355 | 29e30b6792e4f565ac287edaf177225bb9ba4787305a7c1caca40ead66fcb324 |
| Production entry assets/index-CMXTcBQm.js | 1 | 367602 | d139dab60fb0b3015139ead9ae9600beeedcc99f8fcaa583f2caa02be2366d30 |

Cutover entry: assets/legacy-cutover-BMb5jMZ7.js. The general cutover E2E used local shell worker manifest (94 entries, 36118749 bytes, worker SHA-256 26162a416f4a2d88fab335da96e74062b13cd554130420e126d6848d7f09c42f); full training-model runtime and physical phone were not tested.

## Remaining boundaries

The fence relies on current cooperating clients observing the independent database. It cannot revoke older cached binaries, establish freshness of legacy localStorage observations, prove recovery if the anchor is lost with the entire origin, or authorize restoring a file. The isolated anchor protocol is not wired into every writer; do not make a sealed file an authoritative latest-wallet claim. The earlier stale legacy-only renderer counterexample remains open. Next: define and prove an old-binary-incompatible durable writer/version fence, anchor revocation before every cooperating mutation, and explicit reserved-generation restoration with exact readback and crash/abort handling. Until then no owner migration, auto restoration, public-origin activation, production deployment, APK, commit/push, release acceptance or player data access.

Reference: W3C Indexed Database API 3.0, transaction scheduling and durability (https://www.w3.org/TR/IndexedDB-3/). Transaction isolation within IndexedDB supports the transactional design but is not a proof of cross-storage atomicity or checkpoint freshness.

## Evidence file inventory

Relative to the local evidence directory above; SHA-256 is over actual bytes.

| File | Bytes | SHA-256 |
|---|---:|---|
| profileEntryGate.ts.before | 3262 | a8ed22a895b860921c94d265e8fc70e2540d750d35f632d5c8a7a6e6be9cc9f9 |
| legacyWriteFence.ts.before | 2218 | 809ca45f1a439ddb4e734fe59202e5565f10752258496741d25d6ab8a266e835 |
| profileCutoverBrowser.ts.before | 3575 | 9c0216a7a2a8af2ec622966f35e57441d5365e530219a43e5414dda8d446827a |
| recoveryAnchorPresence.test.ts | 4693 | 93e926b58651236bec2da909c43540e4b4b269db4c66129a81c9abc0fa993c86 |
| red.test.ts | 4765 | ba4b78023d52108cb46334ad3c00a66731c310374d5d95b7d23cb2c8c50e7452 |
| vitest.config.mjs | 206 | f18ad67337f69412be35619b8daa5f913184b9e6b487f55423e2875ac7afc6bc |
| red.log | 27050 | da0543dcd2b9ec4e8a6ca49bbd1ce92396a2a81489b09dd413e00ca63886fb00 |
| unit-green.log | 3856 | 80e83bc546b04d43773c3fcd88b18d8a83510fe8758b73b4c558b28d02cedac2 |
| unit-full.log | 146304 | 9b70395da843582abe857c9b163ead7b015af77a02df75f7a3e5fb2ccf5c5f71 |
| build.log | 9432 | 1ad1e7f51f7403848d62dc8871f454a7965d3b669b192ba46bce8404bc30768c |
| bundle.log | 1438 | c37390783055bc1539b8650c8c3bcb315dc07842c122e9a0773f8ea5376a2fea |
| source-before.json | 104031 | 9dae52e776431fa0462395b04acdcd87c78dda0d6afb2a476e4c53536cfcb924 |
| qa-status.txt | 67 | f05e26bd50bd020032abbb2300ced4850dfce4eb02d806b7c8dcc4aaae05468c |
| anchor-presence-browser.mjs | 29692 | 11f46aca45a3ffb80de79f34717f8b52252c52180d7eba288b015f41298ba194 |
| run-browser-final.mjs | 8294 | 6ddf8a7f8483b21c32dadae90f14db89b32122f162c724cbe1af48746c7f5153 |
| cutover-green.log | 2052 | 38fe88b8ba86915066423027dcc1cd9b269cf845b94a8562cb39a50a8eed1b45 |
| anchor-presence-green.log | 1097 | 1a7fbf6a46927df7f7f3dc30bd00a7acfabf43e9b557257961c182392f27155a |
| dist-manifest.json | 12608 | a6f21a6728af82cbd1920d23b670542e092e4665cb7968ed678faa5c4001454d |
| cutover-manifest.json | 10883 | 29e30b6792e4f565ac287edaf177225bb9ba4787305a7c1caca40ead66fcb324 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
