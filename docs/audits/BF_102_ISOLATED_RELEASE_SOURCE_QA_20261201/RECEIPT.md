# BF-102 isolated source release-gate verification

Date: 2026-12-01.
Status: VERIFIED_LOCAL_SCOPED / RELEASE_OPEN.
Workspace: G:/github/BODYFORGE.

## Result
Eight real owned-Chrome source-module scenarios, 796 assertions, all exit 0.
The journal scenario includes three actual synthetic renderer crashes. The separate admission evidence count of 23 is included in the 116 finalization assertions, not additional.

| Scenario | Assertions | Exit |
|---|---:|---:|
| writer-version-fence | 80 | 0 |
| protected-writer | 123 | 0 |
| protected-controller | 90 | 0 |
| reserved-recovery-stage | 119 | 0 |
| reserved-finalization | 116 | 0 |
| multitab | 37 | 0 |
| dedup-recovery | 42 | 0 |
| journal | 189 | 0 |

All eight owned browser profiles had verified cleanup; the isolated loopback Vite server closed. Both the exact web-source and dependency inventories matched after execution. The fresh source snapshot includes the new read-only admission code and test. It excludes Android; no physical camera/phone, full commercial release, production authority, or owner data is claimed.

## Isolation and source identity
- Observed HEAD at snapshot: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81 (dirty local web snapshot, not an exact committed checkout).
- 598 source files, SHA-256 99c75b5b70e073981911eaf8261238307ffab055a81e13c1c4d3acabfd373c80.
- 8748 installed dependency files, 189135525 bytes, SHA-256 43ba5de92163bcb75a08bf0c32e1319b2fd42d0346bb46fe33ca43e1a109815d. No dependency download or install; generated Vite caches excluded from the dependency manifest.
- Isolated reproduction directory: G:\Temp\bf-qa-source-ETR5vq.
- Snapshot includes the two review images already present in the web source tree.
- The first isolation attempt incorrectly compared the prior narrower manifest to the broader release inventory (Android and review assets). No copy/browser run. The second stopped on a changed finalization QA file. Neither failed attempt modified project source.
- The third attempt took and froze a fresh web inventory, verified copied bytes and separate stdout/stderr evidence; process exit 0.
- Current HEAD at read-back: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81; changed or missing paths within the captured source inventory at this point: 1. This is not a guarantee of no newly added paths.
- Changed/missing: src/lib/profileFinalizedRecoveryAdmission.test.ts

## Supplemental release validation
A separate two-file diagnostics candidate requires both finalization and the read-only admission completion record (23 checks), correct order, exact typed flags and one verified cleanup. It rejects missing evidence and older 93-check reports. Candidate parser unit tests: 35/35; actual fresh separate-stream log replay PASS. The candidate is not yet applied to the main source at this receipt creation; avoid invalidating parallel source freezes. The main release runner already includes five protected recovery scenarios from the previous batch.

## Open release boundaries
Ordinary multitab passed on this snapshot, not a falsification of the previously documented stale localStorage renderer counterexample. No finalized-generation gameplay authorization yet; no live data migration or production route enabled. No complete release matrix, physical-device acceptance, deployment, commit, push or release approval by this isolated verification. No source changes in this audit batch except separately staged candidates. Further changes require fresh scoped verification.

## Evidence inventory
Exact on-disk hashes; empty stderr logs are valid when no errors were emitted.
| Path | Bytes | SHA-256 |
|---|---:|---|
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/run.mjs` | 11152 | 0efbbfc181494d4daf58862ff3a15c9feaf271f41455c7b93fd54053d1ea2b50 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/source-manifest.json` | 79116 | 99c75b5b70e073981911eaf8261238307ffab055a81e13c1c4d3acabfd373c80 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/dependency-manifest.json` | 1367942 | 43ba5de92163bcb75a08bf0c32e1319b2fd42d0346bb46fe33ca43e1a109815d |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/isolation.json` | 224 | 16807e0886d09c38425d18eea0828f0250c139ea9d858b41343107b6ca7ab852 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/receipt.json` | 3307 | 20eea98cf203ce3c5f0d2556cfe2b33b9f74c6a9b3c47ffeca7b5f77cc4e57ff |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-writer-version-fence.json` | 189 | fe41141712caafd13827e019b4a4fbe5f170698a0da8649cc5bdd9050356454b |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/writer-version-fence.stdout.log` | 549 | ffc4e5e7bf40b3cfd893b184b7377b4eb65a81d506a85cdb0527f752320ae056 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/writer-version-fence.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-protected-writer.json` | 190 | a4557064bd8158dd3282b20a0a9f4e593ebab09f282cf7b6dde66580707e75bf |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/protected-writer.stdout.log` | 577 | e17ca4e850aed0adae03ef7f6154bd1996deffd571182a03eda5852273b10842 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/protected-writer.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-protected-controller.json` | 189 | 187c34048bcad333923440ab02de229d7f09f094c4be4ef2d6a94a2f88df22d4 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/protected-controller.stdout.log` | 520 | 51a9a28fcefe5a01a4c6e5a0349128e75aab63119b131abd633c98570f5e1a02 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/protected-controller.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-reserved-recovery-stage.json` | 190 | 95a093a14dea907adb0d797a48a48a436837f0ed5e3d036eb398c0c037eea06d |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/reserved-recovery-stage.stdout.log` | 600 | 09e348de10c53f2c4c95ab9442947883bcc0eb0cc5e6654c3ebc90d465bc62cd |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/reserved-recovery-stage.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-reserved-finalization.json` | 190 | cd588ceeff65b4d081d333cee0582caeb71caf3158006f93a89e638e8d0108db |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/reserved-finalization.stdout.log` | 748 | 9313e146e02e876e6a971113202f68973ce9103264602a8e1e92177669f037c7 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/reserved-finalization.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-multitab.json` | 189 | 6fd56c643687f4a802507b533121e080dc9c690137d1a61c3706dc41be94d722 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/multitab.stdout.log` | 4775 | 119400eb6e7265a6ffadd4a40298d70efd825a7297a5270f21148cb16c5a1097 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/multitab.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-dedup-recovery.json` | 207 | 4bc6397718a998e498c88d9a147bf3ff9e34c365db939fc6dd5a3822934d71de |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/dedup-recovery.stdout.log` | 3552 | 093fcdc9811acc17432925b7cc55ceed87390443330ad85b5414285317aae2f7 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/dedup-recovery.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/check-journal.json` | 208 | 124ac05b5734c6832ab6ed5bc70ab8645286aa42cca52af5c40e17268410e824 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/journal.stdout.log` | 12972 | f5f75049b9f7e23a409dbcf2f6de9468dacd75ba915697c0cc2d2e0cd126b274 |
| `.bodyforge-qa/bf102-release-scoped-isolated-r3-20261201/journal.stderr.log` | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| `.bodyforge-qa/bf102-admission-release-gate-candidate-20261201/receipt.json` | 1310 | c0d45695a426e2cf872a26dc3173e58d27f74e64c4531a14c9ef3912084d4d00 |
| `.bodyforge-qa/bf102-admission-release-gate-candidate-20261201/patch.json` | 484 | 6f6cddc073da29a267dabfddbca959640c3c52e7cbf5c9ba55213d8e3cb27bbb |
| `.bodyforge-qa/bf102-admission-release-gate-candidate-20261201/unit.log` | 3529 | 3b1ce1dd4234534c9929c17ba61f4718844b52e7bd987b19e65de4450c93b895 |
