# BF-102 - packed history checkpoint (completion of interrupted turn)
Date: 2026-11-30.
Status: IMPLEMENTED_LOCAL / CANDIDATE_V3_PACKED_PASS / SERIAL_UNIT_BUILD_PREVIEW_PASS / PRODUCTION_ROUTING_BLOCKED / NOT_RELEASED.
Basis: ADR_PACKED_HISTORY.md, previous BF_102_PREPARATION_RECOVERY_20261130 receipt.
Initial run HEAD a46078e91f3cb3c9020c55492d833c3eba430b4d; next turn intake HEAD 3941ea8d8e2f90cd14290201d7a16056059f425a, with 536/536 scoped source hashes exact and clean status before the next patch. No commit/push performed by this agent during completion.

## Measured gates
- 35 focused tests passed, including 12 new codec/adapter tests. TypeScript pass.
- Candidate actual Chrome: 824 assertions, 145 new, 30 v1 / 10 v2 / 10 v3 competing pairs; exact readback, abort/cancel, same-length codec corruption, V3 shared UI and copy. Exit 0, owned cleanup verified. Typed evidence parser 26/26 and actual report accepted.
- Identical 1024 synthetic paid workouts: logical 48529716 code units; encoded V3 records 3992027 units (1025 of 1026 compressed); revision metadata 95394 units. About 91.8% less row-string payload, not measured disk bytes. Changed wallet row payload 113989 -> 10667 units. Desktop seed 556 -> 1424 ms, wallet mutation 769 -> 876 ms; V3 read 604 ms. Single observation, not speedup or mobile benchmark.
- Full serial Vitest: 170 files, 1643 passed, 1 skipped, 158.77 s. Build and bundle PASS: index-BfDl6agR.js 396796 B, reported gzip 122171 B, camera chunk 154276 B, entry reduction 20.1%.
- Completed at next-turn intake before transfer patch: ordinary production preview privacy 17/17 and finish-save 49 assertions/3 cases; both exit 0. Ordinary source multitab 37 assertions, exit 0, cleanup pass. One pass does not refute earlier intermittent stale localStorage visibility failure. No claim BF-102 production route repaired.
- Prior distribution manifest captured before new build: 83 files, exact same as preparation-recovery checkpoint. Source-before/source-after manifest identical; all 9 scoped batch paths accounted for. The next patch is separately tracked.

## Boundaries
V3 remains isolated; full logical reads/CPU, repeated baseline growth, source import/auxiliary recovery, actual activation and old-client exclusion, full release and physical device gates remain open at this checkpoint. The normal entry was unchanged. No owner profile migration, native package, deployment or phone use. Existing Avatar3D chunk warning remains. Code rollback uses exact verified preimages, never reset/clean unrelated work.

| Source | Before SHA256 | After SHA256 | Bytes |
|---|---|---|---:|
| qa/profile-transaction-app-entry.tsx | 16e4e889e3634504ce813fb3339b820a0392ebe379a0d0920823eb9d3d1e901e | 45c83fa93bd4a6180b37bcb31afb95ef6f4595564f439f57eed8ee38ce823648 | 1283 |
| qa/profile-transaction-e2e.mjs | 71e54604e13c1372e002bfef318ad16bbd3c370552b1a2d96c0c880556205c9c | 91a05aa261c4156af3707d30b80aa93021fbe3d98c4338f55ba636369ad4a778 | 88581 |
| qa/release-gate-diagnostics.mjs | a9c8797725db5a77dfaa26d4d433cd31ec0044ceb0a85b9c56fd7edd9cbd028e | 86020e560d2b1a44c52e0680c8369f3abfc24567cea1ff5061b82b6ba86c807f | 15971 |
| qa/release-gate-diagnostics.test.mjs | db3c38bcf987772e0653ea8c0625d4fd61fda6608f28c6956312b68033c3fefc | af03a4cade2ac7a881714f8323272800db35a0b5931678d756c2da6294e22b12 | 22446 |
| src/lib/profilePackedAdapter.test.ts | NEW | 6b5d88b007e76653aa7b4ec1ae1fe9a79174c5bcdd3cbd06f313c4db516d328f | 6703 |
| src/lib/profilePackedAdapter.ts | NEW | 9f6f53373f9dd05baa75b868e3131756ac921e811ed31414b7f7d20a920e77f2 | 5252 |
| src/lib/profilePackedRows.test.ts | NEW | 4b398acc3a115d8da74723e0d4ac5db4d299259012d4eeb591af0ddc52bf6c92 | 3950 |
| src/lib/profilePackedRows.ts | NEW | eaccb7de5d2d076d1815049a55f90d66e328ab952be9730d91bc5adba0ed7667 | 6519 |
| src/lib/profilePartitionStore.ts | c9411c45d37d5ca325179810671e88e0fd55d9f20ebab91a7f141cac37a8bcca | 59cdeb7d66a05c81606439d0645563a65945df262753fbafc9438b2179c71eec | 11111 |

Local evidence: .bodyforge-qa/bf102-packed-history-20261130/
| File | Bytes | SHA256 |
|---|---:|---|
| batch-source.json | 2185 | f269a0db33e32c234c4468f75bf278a9761a4468ed4804fd3b15d78a17964ab5 |
| build.log | 7440 | f4549559fec1ab753df3596390063340d44bf53282371400a29ce81d74d64f94 |
| bundle.log | 1434 | ff76730757cdaf4a5f8cc26b39c21703fd9ca8e22ac0890783515bc4ac4a7f23 |
| dev.stdout.log | 160 | 14cab68cd10f44ea8165da4967cb97cb540e68f9cbc8852db5e8a1a1bc2b6e53 |
| dev-verify.stdout.log | 160 | 80859e4498623ce41d0a39064d6bfe9e6fcd91f8688dcdcb73b1dfff6887e5f4 |
| dist-manifest.json | 14961 | f1a1dee813c3285ba8efce0a80fd626176fef52cf271ca8310453828fdfa8b04 |
| finish-save-e2e.log | 8516 | 8aab4f08aa131ac801a9a5c156b3aac6275e2e10ae9085ef2e5f2d6bf94c56b4 |
| full-unit-serial.log | 154534 | 6b76adf50da5ed14f85fffa7dd1059c8527622184504ace50dcfcabd4651b21a |
| multitab-e2e.log | 9636 | e89b89495be07a6921133d571f6d8946311552b059e54724bb9e5b6ea4cdef3a |
| packed-e2e-01.log | 5680 | e32654cf844ce9e30f0a10bdeded44a99ca9aca944af699393da8f877ea774dd |
| packed-unit-01.log | 1380 | d757e707b0ac5ffc18ca4d809aec4fc416fda2f1c28127361d67909422ad95d2 |
| parser.log | 5190 | 21cc493966cb9210fd7f8eb2d5e438331f4840be49dda98b52a94a88243a4253 |
| parser-actual.log | 206 | d92efd32f04ddac26e110ed3cff47dd2df862a66c356d9c483dd3083bb746b43 |
| preview-verify.stdout.log | 78 | a13f1efe27c22b29fed5a0856e61360d52bb32dacd44588c80c31587f75f7c42 |
| privacy-server-e2e.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| source-after.json | 96423 | 30a4a27a1591ba975061a49df06118e8edd7bbb2d63a652ce5a48722eb71890a |
| source-before.json | 96423 | 30a4a27a1591ba975061a49df06118e8edd7bbb2d63a652ce5a48722eb71890a |
