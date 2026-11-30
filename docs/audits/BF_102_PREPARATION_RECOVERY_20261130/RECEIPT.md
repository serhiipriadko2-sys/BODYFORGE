# BF-102 - preparation parking and late-result continuity
Date: 2026-11-30.
Status: IMPLEMENTED_LOCAL / CANDIDATE_PREPARATION_PARKING_PASS / SERIAL_UNIT_BUILD_PASS / PRODUCTION_ROUTING_BLOCKED / NOT_RELEASED.
Basis: BF_102_PARTITIONED_PROFILE_20261130/RECEIPT.md, ADR_PREPARATION_PARKING.md, BF-102/BF-104 in master roadmap.
Workspace: E:\github\BODYFORGE; HEAD a46078e91f3cb3c9020c55492d833c3eba430b4d. No commit, push, deployment, actual owner profile migration, native package or physical-phone test.

## Actual changes
- Added exact private parked preparation records. Explicit observed-revision maintenance moves a ticket atomically, releases an open slot, retains the original raw bytes, and never modifies a wallet or claims a completed workout. No timer expiry, inferred owner inactivity, silent deletion or automatic maintenance. A matching late completion consumes either one open or one parked ticket under the existing exact binding and epoch rules. Reject duplicate/contradictory tickets, stale parking, terminal collisions and injected private seed/migration keys. An abandonment acknowledgement for an already parked ticket preserves it.
- A distinct preparation-limit outcome keeps the candidate settings accessible at 32 open tickets. Candidate settings expose open/parked counts and require selection plus confirmation; cancel makes no write. The UI warns against parking an active session in another tab. A checked candidate copy preserves parked originals without crediting them, requires no open/active results, and retains separate destination-only restore semantics. The ordinary entry is untouched.
- Replaced repeated paid-ID list scanning in retainsSettled with prebuilt Set membership, keeping same-profile and ready-state conditions. This is a CPU algorithm improvement, not elimination of full-history reads or evidence of mobile speed.
- Expanded actual candidate Chrome proof with 63 checks: capacity, actual UI and cancel, injected IndexedDB parking abort, exact original and wallet readback, concurrent late result/park, single payout, stale decisions and parked-copy restoration. Typed release diagnostics require the new 23-field report and at least 679 checks. No new dependencies, economy changes or lockfile edit.

## Verified gates
| Gate | Result |
|---|---|
| Previous source intake | 531/531 exact hashes, no drift |
| Focused candidate unit tests | 36/36; 6 new tests across existing suites |
| TypeScript | PASS; final build exit 0 |
| Candidate real Chrome | 679 checks (63 added), 30 v1 and 10 v2 competing pairs, actual abort/readback, capacity 32, late parked settlement, parked-copy; exit 0; one owned browser verified cleaned |
| Capacity and recovery UI | 32 open -> cancel 32/0 -> park 31/1 -> new ticket 32/1 -> late paid 32/0; exact original preserved before stage; wallet 100 coins before stage, 135 after first settlement; same result replay no additional reward |
| Concurrent parking/staging | Compliant candidate race produces durable result, no contradictory parked row, and exact single settlement; separate pending sessions retain original data |
| Long synthetic history regression | 1024 paid originals plus primary/backup; 48529716 logical code units; exact originals and 57996583-byte copy preserved |
| Typed release diagnostics | 26/26 including negative proof cases; actual candidate report accepted |
| Release-style sequential Vitest | 168 files; 1631 pass, 0 fail, 1 skip; 158.61 s; exit 0 |
| TypeScript/Vite production build | PASS; index-BfDl6agR.js |
| Bundle gate | 396796 B entry, reported gzip 122171 B, camera chunk 154276 B, 20.1% entry reduction vs 496761 B baseline |
| Production preview privacy | 17/17; HTTP 403 + no-store; app HTTP 200; exit 0 |
| Production preview finish-save | 49 assertions, 3 cases, pinned entry/pose, exit 0, owned cleanup verified; typed report independently accepted |
| Source integrity | 532 git-visible scoped paths before/after identical, all 15 batch paths accounted for (14 modified, 1 new), all 14 preimages match previous verified hashes; two ignored review PNGs separately verified unchanged |
| Distribution integrity | 83 files, 36059603 bytes; exact prior distribution manifest, no private paths/empty files/symlinks/case collisions; new candidate marker files = 0 in ordinary JS distribution |
| git diff --check | PASS; LF/CRLF warnings only |
| Full release runner / current product cross-tab issue | NOT RUN as full release; prior legacy P0 remains OPEN |

No failed new candidate browser or focused test run in this checkpoint. The ordinary build retains the existing large Avatar3D chunk warning; one unit test remains skipped. One desktop timing observation is not a mobile benchmark or proof of a performance improvement. No universal zero-error claim.

## Remaining production gates and decisions
Parking frees an open slot, not total storage capacity. Parked records and repeated historical baselines still consume bounded storage; full snapshot clones and readback remain. A revision conflict can interrupt a still-active other tab: parking is not proof of inactivity or a promise to recover frames/results never received. Old clients cannot be presumed to recognize a new parked key; no production cutover was performed. Remaining work includes exact baseline storage scaling, full-history read optimization, auxiliary/opaque recovery and legacy-to-v2/reverse migration, real quota/renderer-interruption tests, old-writer exclusion, production multitab repair, full release and physical phone acceptance. Source data and real player profile remain untouched. See ADR for alternatives, boundaries and rollback.

## Source preimages and after hashes
Rollback only verified paths: compare current after hash; restore exact basename.before from .bodyforge-qa/bf102-preparation-recovery-20261130; remove only known new files after exact hash confirmation. No reset/clean of unrelated work.
| Source | Before SHA256 | After SHA256 | Bytes |
|---|---|---|---:|
| qa/profile-transaction-e2e.mjs | 428c3f5cccf66b0f207b2d9fe12bd3da21b830cf6bf29a9399b862b00741d110 | 71e54604e13c1372e002bfef318ad16bbd3c370552b1a2d96c0c880556205c9c | 70237 |
| qa/release-gate-diagnostics.mjs | fceaa4dd5828bc83c58673c12f24196def23bc2082b8410f818dfd857cdbe754 | a9c8797725db5a77dfaa26d4d433cd31ec0044ceb0a85b9c56fd7edd9cbd028e | 15876 |
| qa/release-gate-diagnostics.test.mjs | 764d3f65ad42bc8581f0f2a4aa49f53a66ed64b349640e275d138b75081ec8a9 | db3c38bcf987772e0653ea8c0625d4fd61fda6608f28c6956312b68033c3fefc | 22291 |
| src/components/CandidateCopyPanel.tsx | c96ee42474327634998545e9f81edefc72a09bc0cab2e2d08ba6b1c054419d42 | dea4614cb8dbb6fe5a48c01c9582d3b2fda47ad87e70d37cfe7a036204f3b153 | 9069 |
| src/components/CandidatePreparationPanel.tsx | NEW | 4f1f498cd3bd9c630b0947bb18c59c6834e41b549015935fab23a2b9057f282c | 3940 |
| src/components/TransactionalAppCandidate.tsx | 172534e208f038c1bdf77520ba34ca00e0285d619a7f5e4f1f2e7b3db81d63d6 | 1ba08bff7a37ad635f986b55b1879d0fbde063dd37f38e5d6d752270f109fcde | 3815 |
| src/hooks/useTransactionalProfileStorage.ts | b009c2818b87b9eebe22a03351c2d1817189276d754b8a9aa1d0ec1383fd1802 | a59c457c4857582ff53a17b66f20bdec6d11784edba1aa3b04070a56a452dd79 | 1802 |
| src/lib/profileTransactionController.ts | e449eb5e5dfcc4d4c83a95b85da53cf1bf6c3bd3f8ce0dba12a5055076486989 | 9bc7057c59489b628fda5201ced9c521b2c0af3a20d1f5a81f934e012068ff82 | 13802 |
| src/lib/profileTransactionCopy.test.ts | d8646e9af042bea0f311730b727ce7b0eb0c1e9ad8405a35edf09975280e8757 | c4c585fd7abde762d0b5f6bc08b2c7130621b05d6bb3e5437515d3ad51c3a046 | 7885 |
| src/lib/profileTransactionCopy.ts | aa121b0e6c6de5394b8c2d1d4ed08023ef65fe724049a46cc4ef3784acf87342 | 832f08205a9eb8596740fd77a7b0870241abfa01e25c796ae31be96aa37fe0ed | 7840 |
| src/lib/profileTransactionOperations.ts | 3aef7ea513afd31aad84ae5bf21744dc7e5b53299a85371cce1e5acad582382a | 75819a6507fadd2129daa3a3310990d81118b54b680d32c8dc590165006d1ab6 | 11225 |
| src/lib/profileTransactionSession.test.ts | 5d22d193f117792bde7480d2ecdaa9e3af4580bff7a1b8a20cb3e657a5282229 | e9ee2b4731a22123b3fd9ac794f71bfe16666890b9d1a172ee73f5149ff742ac | 16364 |
| src/lib/profileTransactionSession.ts | aa8eaba6fece822fb1fb532b84e6ed022a63e3b098b392018a05b6aaf1d7c78b | 0ad56b3ee3b32cadc01232325a5277a3b1e8a7bd4b4133722a1a549c69ceaf58 | 12659 |
| src/lib/profileTransactionSnapshot.ts | 3412248677e302aa1a48b0ccb66837c791c25e4f49db65f757ff2040ead7f921 | 6828408dbb64736753dd1f5c7be5a6e6d1f1786f6ffd1217d9973d55f322ed29 | 4480 |
| src/lib/profileTransactionView.ts | 2e701e38cd47de2a51d3a48765b97a75a7809fe1caee137abdee6fcf719f2fc5 | f9be5263f79f8cc40d03ab82141c00d37857be876c5bfbe965bdf1f89f7b0da0 | 4434 |

## Local evidence (.bodyforge-qa/bf102-preparation-recovery-20261130/)
| File | Bytes | SHA256 |
|---|---:|---|
| batch-source.json | 4055 | af13494bfb69caf13807709971cd07984e2d646dc310c1b14d1a29b31c614efd |
| build.log | 7440 | 44656a3d557aa3b6d2742a73006b6c75c53bb58d92a649718b372bba867fd6ca |
| bundle.log | 1434 | 952180de2d5d25fff7783ef0d4a0a1039747d3dc702eec4458b175f62a64ef4b |
| dev.stdout.log | 160 | 7991f54c37aa4d0490425c7b930539c9044f5b9355f87761ecfa13f9b52f0df7 |
| dist-manifest.json | 14961 | f1a1dee813c3285ba8efce0a80fd626176fef52cf271ca8310453828fdfa8b04 |
| finish-save.log | 8466 | 1dfea929f77a610511c52f864161690fa9b779df853b761d14d4f021834617ef |
| full-unit-serial.log | 154006 | 0d958ad29c80eeaa4f5be7a141ffdc60ed05d267ddca18c118e28d497b2ee150 |
| parser.log | 5198 | a54a967a0adf4a592634a5c14825b6c3fd107fa9bbd0c5b9bcf7acf4d0d947d2 |
| parser-actual.log | 206 | 7e9eae00baccd5a59f8fa8cff2a8570fe3eb99a26a0403c6681f4c2aa6580af3 |
| parser-finish-actual.log | 204 | 6423a62711b97437fcc0f158d46d43a860f335feeacc2c9723be28b6f308cde0 |
| preparation-e2e-01.log | 4370 | 94c40d0dec67102a9561242d0d47561ca311a81f5f050eb946adbd8dcf6a8ab0 |
| preparation-unit-01.log | 1412 | 37e88155c895b4e87c71a3a2fc848cd6959d946563a566b459ebc785b69283b8 |
| preview.stdout.log | 78 | 524fd50deb94efc3dd37e7824912548f0ffae6b547e427b5d4320c7cce7b256d |
| privacy.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| source-after.json | 95699 | ca82dab07e73fccf6d1043e356bb67990c80e69b0e0bec6b2941d68ac21ea785 |
| source-before.json | 95699 | ca82dab07e73fccf6d1043e356bb67990c80e69b0e0bec6b2941d68ac21ea785 |
| ADR_PREPARATION_PARKING.md | 5304 | a561c4fa01940a1da22eec85bc250175baed8f97dfb07ec73552ee42ec11fa6e |

Delta: explicit preparation parking and late-result continuity. D: exact source/production manifests and retained test evidence. Omega: local scoped PASS, production blocked. Lambda: reopen on source drift, gate failure, unresolved capacity, migration or old-writer conflict.
