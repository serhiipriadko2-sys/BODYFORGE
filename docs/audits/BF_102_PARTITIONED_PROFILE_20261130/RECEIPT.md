# BF-102 - partitioned profile and verified candidate copy
Date: 2026-11-30.
Status: IMPLEMENTED_LOCAL / CANDIDATE_V2_COPY_UI_PASS / SERIAL_UNIT_BUILD_PASS / PRODUCTION_ROUTING_BLOCKED / NOT_RELEASED.
Basis: BF_102_BOUND_SESSION_20261130/RECEIPT.md and ADR_PARTITIONED_CANDIDATE.md.
Workspace: E:\github\BODYFORGE; HEAD a46078e91f3cb3c9020c55492d833c3eba430b4d. No commit, push, deployment, actual owner profile migration, native package or physical-phone test.

## Actual changes
- Added isolated v2 IndexedDB namespace with revision metadata and records in two stores under the same strict transaction. Compare observed generation/sequence, validate ordered record keys and logical size, apply synchronous draft, write/delete changed rows only, exact logical readback and transaction completion before acknowledgement. Missing/orphaned/corrupt structural records fail closed. V1 namespace and old 16 Mi single-head bound retained. V2 total 64 Mi UTF-16 code-unit bound, per-row 16 Mi bound and max 100000 entries; these are application bounds, not browser capacity guarantees. Full-history reads and repeated baseline storage remain.
- Added exact canonical JSON candidate-copy format, source revision check, SHA-256, strict structural and semantic paid-history proof, quiet-state gate, immutable issued plan, explicit empty-destination-only copy. No unresolved/foreign/disputed/opaque rows silently dropped; recovery-evidence export remains separate. Copy not authenticated, no auxiliary settings, no legacy production import or automatic authority selection.
- Added isolated candidate file UI: prepare and download Blob separately; strict UTF-8 read-only inspection; tamper rejection; cancel; explicit restore only when separate destination is injected in QA; exact independent readback. Ordinary App entry stays legacy. No source/owner data mutation.
- Fixed projected-recovery history read fence. Strengthened typed release candidate evidence to require 19 fields and 616 assertions including v2 rows, ten v2 competing pairs, 1024 history fixture, exact copy restore and candidate file UI.
- No reward rate changes, no dependency installation or lockfile edit.

## Verified gates
| Gate | Result |
|---|---|
| Previous source intake | 525/525 exact hashes, no drift |
| Focused candidate unit tests | 30/30 at initial v2 step; 8 new tests, 5 files; prepared-case extension subsequently covered by full suite |
| TypeScript | PASS; final build exit 0 |
| Candidate real Chrome | 616 assertions, 30 v1 and 10 v2 competing pairs, actual abort/readback, structural corruption and exact copy; exit 0; one owned browser verified cleaned |
| Candidate settings copy | Actual v2 UI export Blob, tamper rejection, inspection/cancel zero target writes, explicit separate restore, independent reopen; no legacy profile reads/writes |
| Long synthetic history | 1024 paid originals plus primary/backup; 48529716 logical UTF-16 code units (above v1 total bound), complete history, exact original rows preserved |
| Wallet write logical payload | 2 changed records = 113989 code units, 1 revision metadata = 95395 JSON code units; sum 209384 vs 48529716 full logical units, about 232x smaller; NOT physical disk bytes or latency speedup |
| Desktop fixture timing | Final run seed 530 ms, wallet mutation 782 ms; one observation, not a mobile benchmark or SLA |
| Large exact copy | 57996583 UTF-8 bytes; SHA-256 validated; independent exact restore into new generation; source unchanged |
| Typed release diagnostics | 26/26, including negative proof cases; actual 616 report accepted |
| Release-style sequential Vitest | 168 files; 1625 pass, 0 fail, 1 skip; 158.70 s; exit 0 |
| TypeScript/Vite production build | PASS; index-BfDl6agR.js |
| Bundle gate | 396796 B entry, reported gzip 122171 B, camera chunk 154276 B, 20.1% entry reduction vs 496761 B baseline |
| Production preview privacy | 17/17; HTTP 403 + no-store; app HTTP 200; exit 0 |
| Production preview finish-save | 49 assertions, 3 cases, exact entry/pose pinned; exit 0, owned cleanup verified; typed report independently accepted |
| Source integrity | 531 git-visible scoped paths before/after identical, all 15 batch paths accounted for (9 modified, 6 new), all 9 preimages match previous verified hashes; two ignored review PNGs separately verified unchanged |
| Distribution integrity | 83 files, 36059603 bytes; no private paths/empty files/symlinks/case collisions; v2 authority/copy marker files = 0 in ordinary JS distribution |
| git diff --check | PASS; LF/CRLF warnings only |
| Full release runner / current product cross-tab issue | NOT RUN as full release; prior legacy P0 remains OPEN |

Initial new harness syntax check rejected a duplicate local declaration; fixed block scope. First actual expanded run then timed out because it targeted a previously closed test tab; replaced with fresh owned tab, reran entire candidate and obtained 599 assertions. After actual file UI extension entire run passed 616. Failed logs retained where available; no failed run counted as PASS. The ordinary build still reports existing large Avatar3D chunk warning. No universal zero-error claim.

## Remaining production gates
See ADR_PARTITIONED_CANDIDATE.md. New database still reads/clones full snapshots; 64 Mi code-unit total bound and repeated historical baselines require additional architecture/real-device measurements. Orphan preparation lifecycle, auxiliary/opaque recovery, complete legacy-to-v2 and reverse migration, old-client exclusion/versioned activation, physical phone and complete release gates remain open. No automatic migration or fallback to stale legacy storage. Ordinary production still uses legacy storage and the prior reproduced stale-writer issue is not repaired by candidate proof. A successful copy into a new isolated DB is not a production cutover.

## Source preimages and after hashes
Rollback only verified paths: compare current after hash; restore exact basename.before from .bodyforge-qa/bf102-partition-20261130; remove only known new files after exact hash confirmation. No reset/clean of unrelated work.
| Source | Before SHA256 | After SHA256 | Bytes |
|---|---|---|---:|
| qa/profile-transaction-app-entry.tsx | 7697535264c3eaec123dc1808a2d35e6b6ace41549f1a124a6a1eaa36237092f | 16e4e889e3634504ce813fb3339b820a0392ebe379a0d0920823eb9d3d1e901e | 1158 |
| qa/profile-transaction-e2e.mjs | 88d06722acc2786457d2e351e40979c2625f5c12c388666a1f661a84611ab4e6 | 428c3f5cccf66b0f207b2d9fe12bd3da21b830cf6bf29a9399b862b00741d110 | 60050 |
| qa/release-gate-diagnostics.mjs | 5e4568de0a9092d29176195cb8a874c99349f16e93c490b7860609e31bbac4f9 | fceaa4dd5828bc83c58673c12f24196def23bc2082b8410f818dfd857cdbe754 | 15753 |
| qa/release-gate-diagnostics.test.mjs | 42ebe23d8ee7857e696423b117ca420c2b28ad075e358c5775e81f2528a83142 | 764d3f65ad42bc8581f0f2a4aa49f53a66ed64b349640e275d138b75081ec8a9 | 22092 |
| src/components/CandidateCopyPanel.tsx | NEW | c96ee42474327634998545e9f81edefc72a09bc0cab2e2d08ba6b1c054419d42 | 8947 |
| src/components/SettingsFaq.tsx | 269c42f0c2e543346485cc3ce8a2b26d5153ef1cd8e3d766be6bc5a49ae40c56 | 17d59cf1fd012fb9e20f9c92882c306098106744ff714da863ed71cba34c024e | 9308 |
| src/components/TransactionalAppCandidate.tsx | 777e443d0c711cef1e03c10edd0825dff4ea9e81a3efe3442ea576c442dcc228 | 172534e208f038c1bdf77520ba34ca00e0285d619a7f5e4f1f2e7b3db81d63d6 | 3144 |
| src/lib/profilePartitionLayout.test.ts | NEW | caa8f051e96c8b739cb3d4f9f7b7272bdf8956e1970a17b55a8cb131d315740d | 3428 |
| src/lib/profilePartitionLayout.ts | NEW | 1add4b23312dd77831e71ca9d96f56cbaed89fa9b2554d6590a5852bfed5148c | 2892 |
| src/lib/profilePartitionStore.ts | NEW | c9411c45d37d5ca325179810671e88e0fd55d9f20ebab91a7f141cac37a8bcca | 10287 |
| src/lib/profileTransactionController.ts | f22995ce5b6fe956c41d5c552ac635fa78b5e14046c17575501ce06f5f1fdca4 | e449eb5e5dfcc4d4c83a95b85da53cf1bf6c3bd3f8ce0dba12a5055076486989 | 12651 |
| src/lib/profileTransactionCopy.test.ts | NEW | d8646e9af042bea0f311730b727ce7b0eb0c1e9ad8405a35edf09975280e8757 | 6474 |
| src/lib/profileTransactionCopy.ts | NEW | aa121b0e6c6de5394b8c2d1d4ed08023ef65fe724049a46cc4ef3784acf87342 | 7268 |
| src/lib/profileTransactionSnapshot.ts | ed5af13c3347b1bf59750d5a4d1a474d64c322c4c31503e9f39fb3dee09999c4 | 3412248677e302aa1a48b0ccb66837c791c25e4f49db65f757ff2040ead7f921 | 4327 |
| src/lib/profileTransactionView.ts | b3ed8d8cf7ae3a4143ffab58892c023c31acde42587e63c738a3906bb6a222b9 | 2e701e38cd47de2a51d3a48765b97a75a7809fe1caee137abdee6fcf719f2fc5 | 4356 |

## Local evidence (.bodyforge-qa/bf102-partition-20261130/)
| File | Bytes | SHA256 |
|---|---:|---|
| batch-source.json | 3714 | eb23cd0ed4ac2c9b453a427a61298df1667a746b667e307dcf68a3f7609dd96b |
| build.log | 7440 | 9419d8f2a98cba5e65344a703f0d9117ce3750398b4805e29a09d378c2c55b9a |
| bundle.log | 1434 | b0fac3bc32c4b97df434b5a8efdfc02a4c436d31311bde1ae1d9da6edf1cdaad |
| dev.stdout.log | 160 | 800b79c83cd65a65956029f5d6786493f902ec592a1dac6a913d39b914c9fbbc |
| dev-02.stdout.log | 160 | 9d5b8a07b7910c7ba386a9993932b809b2a16b1b549f7473e9996a27ac8272e5 |
| dev-ui.stdout.log | 160 | 68b13472d199515efb2bbc7ed0bbf85dc9b895c434a173fee4df945b1ed27c76 |
| dist-manifest.json | 14961 | f1a1dee813c3285ba8efce0a80fd626176fef52cf271ca8310453828fdfa8b04 |
| finish-save.log | 8518 | 16dcd5a1b4334c256c0e31a124648a039f358491fb9166f388541ae0460fe0e0 |
| full-unit-serial.log | 153742 | b9467ece37d1ecab08558be8e67ed256538243c10018887a9c21374714615783 |
| parser.log | 5198 | 40c899df015d48f6ce57b3f1bd4615c0fa65a73f6ce6c53d90fb8e3e4443adc3 |
| parser-actual.log | 206 | bff90fdad13005e76930b4e6f7c7f2aa875f7ce4318e1bb3f3cfc7c67748ad88 |
| parser-finish-actual.log | 204 | 6423a62711b97437fcc0f158d46d43a860f335feeacc2c9723be28b6f308cde0 |
| partition-e2e-01.log | 3140 | d78bf52a5928ced98b1eca6fd8689625c899e250d0f2d4e831e01877a0c21668 |
| partition-e2e-02.log | 3572 | 762d3cbda01b323e01d7ed18470df2de7dc1fb3164cc015c3e78db4a5fc3b3b3 |
| partition-ui-e2e-01.log | 3822 | 9d52b4c2923ddf227f9f4128409ea065310e9356432191c9fc9933e9143b1c8e |
| partition-unit-01.log | 1410 | c09a4d2ed64118dcb83c9293e8c78e6a716f8035b6c918a8f31158c9557f1a5b |
| preview.stdout.log | 78 | d26c8ca1d0270194cc56a9c7438edca6889563c147e1619ff12710a0e453d58d |
| privacy.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| source-after.json | 95505 | 4ccb32397905077fc39f644f73fed82917b8f1533a7185de7ffd7daec14bff32 |
| source-before.json | 95505 | 4ccb32397905077fc39f644f73fed82917b8f1533a7185de7ffd7daec14bff32 |
| ADR_PARTITIONED_CANDIDATE.md | 6543 | 63e3b93ebe1187253e1497fe3fb2ab3a10a05a615ec0009aac6517fd4b01741b |

Delta: partitioned candidate and verified copy UI. D: exact source/production manifests and retained test evidence. Omega: local scoped PASS, production blocked. Lambda: reopen on source drift, gate failure, unresolved capacity, migration or old-writer conflict.
