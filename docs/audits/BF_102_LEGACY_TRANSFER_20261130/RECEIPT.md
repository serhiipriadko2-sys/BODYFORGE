# BF-102 / BF-104 / BF-106 - portable legacy transfer checkpoint
Date: 2026-11-30.
Status: IMPLEMENTED_LOCAL / TRANSFER_PASS / SERIAL_UNIT_BUILD_PREVIEW_PASS / LEGACY_MULTITAB_FAIL / PRODUCTION_ROUTING_BLOCKED / NOT_RELEASED.
Basis: ADR_PORTABLE_TRANSFER.md and BF_102_PACKED_HISTORY_20261130/RECEIPT.md.
Workspace: E:\github\BODYFORGE. Intake HEAD 3941ea8d8e2f90cd14290201d7a16056059f425a, clean at intake, previous 536 scoped source hashes matched. Existing commit preserved; no agent commit, push, deployment, APK or owner-profile migration.

## Implementation
- Ordinary application exposes an explicit lazy-loaded legacy transfer export panel. Captures existing profile, backup, epoch, replacement/quarantine data, durable journal originals/bases/states and four auxiliary records with exact raw values. Two captures under ordered locks; absent journal read does not create a database. Canonical JSON SHA-256, 16 Mi capture / 32 Mi file limits. File is point-in-time evidence, not proof of quiescence or authenticity.
- Explicit file inspection and confirmation on isolated candidate surface only. Unresolved data stays evidence-only. Restore only to absent candidate destination, no overwrite, auto-activation or automatic retry. Source bytes unchanged. Auxiliary archive and source digest retained atomically but not applied to preferences. Readback and candidate copy include archive.
- Added mandatory typed source-legacy-transfer gate and qa:legacy-transfer command. No dependency or lockfile change. Ordinary application continues using legacy storage.
- 18 scoped source/QA files (11 modified, 7 new). Original preimages and batch ledger in private QA directory. Source manifest scope 543, dist 85.

## Measured gates
- Focused Vitest: 26/26, five suites, eight new tests. Full serial Vitest: 1651 passed, 1 skipped, 172 suites, 157.86 s, exit 0.
- TypeScript and Vite build PASS. Entry index-Be_wEf29.js 396897 B, gzip 122219 B, camera chunk 154276 B, entry reduction 20.1% against 496761 B baseline. Export module LegacyTransferExportPanel-BlAMztgc.js 7834 B. Exactly one export marker; zero candidate activation markers in dist. Existing large Avatar3D chunk warning persists.
- Production preview: privacy 17/17; actual compiled export 17/17, independent SHA-256 and exact source readback, 1541-byte synthetic file, no uncaught exception; ordinary finish-save 49/49 across three cases. All exit 0.
- Actual Chrome candidate regression: 824/824, exit 0, including competing writers and packed/partitioned long history; transfer actual UI 55/55, exit 0, source export + independent reopen of destination, tamper rejection, cancel, existing destination fence, absent journal no creation. Candidate transfer is same-origin distinct database names, not cross-origin proof.
- Dedup recovery: 42/42, exit 0; journal: 189/189, three actual renderer crashes, exit 0. Typed evidence parser tests 27/27 and positive actual gate reports accepted.
- NEGATIVE GATE: ordinary source multitab exit 16, failed after six checks. Earlier intake run passed 37 checks; latest run is authoritative evidence of intermittent failure, not superseded by success. First writer saved coins=110, queued second writer saw stale coins=100 matching expected=100 despite actual Web Locks queue; second saved coins=900 instead of reporting conflict; final=900, backup=100. Both reported saved. Typed parser rejected incomplete positive evidence. This reproduces the known legacy localStorage stale-writer issue, not a transfer-target defect. Batch command stopped exit 1; owned dev server stopped. All launched test browser cleanup reported zero remaining. No retry to manufacture a pass.

## Integrity and limits
- 543/543 source and 85/85 dist files matched saved size and SHA-256 on readback; 11/11 original preimages matched; dist total 36068681 B; source before/after manifests identical; git diff --check exit 0 (line-ending warnings only). Initial final readback command accidentally wrapped a JSON array in a nested PowerShell array; corrected read-only check passed, no file changes caused by that command.
- No physical phone, camera or APK test in this checkpoint; camera-dependent browser cases synthetic. Full release runner not run. No production activation, no live migration, no actual player profile used. Auxiliary settings archive is inert. Export file checksum detects accidental corruption but is not a signature.
- Decision: preserve the old source, fail closed for destinations, and block release until a single new authoritative route and old-writer exclusion are proven. Next: isolated actual application pilot on a separate origin, explicit import and reopening, authority/rollback protocol and fresh release gates. No completion claim for BF-102, BF-104 or BF-106 as a whole.

## Evidence inventory
Private evidence root: .bodyforge-qa/bf102-legacy-transfer-20261130.


| Evidence | Bytes | SHA-256 |
|---|---:|---|
| batch-source.json | 4449 | 04479298a1396ef5eee0265c1ffec2342fe922d7eaebc4bb1a257429d2dc050b |
| source-before.json | 97734 | 476e3b89ea4f489f4721f43c5d2f0a453618bc1c3bb4aa60548e85a2c43b6fb5 |
| source-after.json | 97734 | 476e3b89ea4f489f4721f43c5d2f0a453618bc1c3bb4aa60548e85a2c43b6fb5 |
| dist-manifest.json | 15340 | 321aa4ca41618b8450f4918c2058a397afbf38ce5855221d199a98b7c5919eb5 |
| transfer-unit-01.log | 1404 | 9656dc7cf23d97e37b3c6855f43a93a07af096d962a1518b9d5aa8b58e14bed1 |
| full-unit-serial.log | 154886 | 7effa5b849586f2ff1df0bdd50b995c2d329fbbeb660dde3a429ba22652aa275 |
| build.log | 7772 | b35f6359a7401931a70d87abad9b7b8ac6a9d79e891cbc6293ab2edca08d1211 |
| bundle.log | 1434 | 0a5d9e970a7930392553b553ab9032b24bb3c2fc57f57e94bdcf92c8abbb961a |
| parser.log | 5378 | de6d966857b776dbaa56f1a0735e0bf5fe2cb3e955793c8ec4b5c2df4f5a0537 |
| parser-actual.log | 204 | 3bd029ae5875be8510aaf8c80332e13c94998d993ce216f561f2803bb6295954 |
| privacy.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| preview-export-check.mjs | 7964 | 6f02266484b38daf41192be77d074b8800e718b2495d4b0a11a4fa9db5c56532 |
| transfer-preview.log | 722 | c13797364e187d5f3fe38e081f6f57bf3e8d457c09c432853a1e63bcb61fbf33 |
| finish-save.log | 8518 | 6451ecba64a4caa8083a47fedfdabc668c5e12cf01d9c07fb70457429dcf1613 |
| candidate-regression.log | 5680 | 15ada14ec7538011ac2136c2588302b6d67f8c1071e886c5804ebe7ce5df6dd2 |
| transfer-final.log | 1090 | fc76797ce3f1644b14fbe489f3bf2397ed73ff0b85a8659578058719ff8eeef1 |
| dedup-regression.log | 7196 | 82e2b5b16ccdcbd7a5f2e91feacdaedaf55b6656242670fb4e3c8b2d71f32ab5 |
| journal-regression.log | 26314 | 6fa8cc81e3c89966a1f6f6a4a2389e76c618146bd04f3fa76f14c137e2f33bba |
| multitab-regression.log | 6832 | f271953ce417bea69e196f6e2a6fe83ce347b31f043d782d54d7efe5da2a42f8 |
| typed-finish-save.json | 104 | 5ebc9ac7eb364aab5e7b08b0127c322bd9c240171d58a292a513931b6905ea67 |
| typed-candidate-regression.json | 105 | faee1a3895bac9b29751e449a3d2b7dd8821a45170ee9252fc7942c670325087 |
| typed-transfer-final.json | 104 | 90780343396580b0381af0955bf716d175c3bed4e9bd8512c996647f6c14b38f |
| typed-dedup-regression.json | 116 | 81d4fcda74afa3a9e59fc764cc1685be76d6814a4bd20bc01e16372efc0f12af |
| typed-journal-regression.json | 117 | af0a3832e46ff8a01565f75fb7153d8d518135ecbc865cf7bfe2e5976ae03ce2 |
| typed-multitab-regression.json | 135 | cce863f6f77914d86f61fcc5554eb552fd800310683752bbaf103c4e60a31a97 |

## Architecture decision and previous checkpoint
- docs/audits/BF_102_LEGACY_TRANSFER_20261130/ADR_PORTABLE_TRANSFER.md : 4588 B; SHA-256 bf27335a8552a8218e79d1d26109e1d16f1f9b26889f53902e47b89b7f9f1257
- docs/audits/BF_102_PACKED_HISTORY_20261130/RECEIPT.md : 5757 B; SHA-256 6754a39616c0059b18b8ad4fee971938fb30cfedf51105db6baa66215089b04a

## Delta / D / Omega / Lambda
Delta: explicit portable source-to-candidate transfer implemented and verified locally.
D: manifests and typed reports above; latest legacy multitab failure retained.
Omega: scoped PASS only; production cutover BLOCKED.
Lambda: separate-origin actual pilot, authority/rollback and old-writer exclusion, then mandatory fresh gates.
