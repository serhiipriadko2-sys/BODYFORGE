# BF-102 — offline registration authority — verification receipt

Date: 2026-12-01. Workspace G:/github/BODYFORGE. HEAD 3941ea8d8e2f90cd14290201d7a16056059f425a.
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 remains OPEN.

Implementation: registration now uses the same exclusive profile authority guard as cutover; re-observes registration/controller, permission and network after grant. Explicit disable preserved. New actual-worker browser fixture uses pinned compiled app/cutover bytes and local-only shell resources. Real registration, cache-only launch, refusal during registration/control, late registration refusal, cached V3 refusal, unregister acknowledgement versus actual controller release, and successful reopen tested. No automatic worker unregister or owner data migration.

Scope: six modified files and one new QA fixture, exact preimages verified. Concurrent changes to profileCutover.ts and profileCutover.test.ts at intake preserved and not attributed to this patch. All 573 source files read back; 40018139 bytes. Canonical source inventory digest 12f4f0b7d03ac50ac59dc86095f2db08cea721837aaf0bbe775de2f393fe3b4f. Final source manifest file SHA-256 5656092f30da51e2e9342a8e018475f324f19bb8630cf4ff6e2f123168793bd4. Batch manifest file SHA-256 f010b7b5a2d4d7c730e6d884a42f6efbcd0d04b8ecf6351bbb5584e66aba81bc. ADR SHA-256 c0373f432ebb7be2496348da5a241716290bc3c3d84b2ae3c3a7bc7ae18afb69.

Verification:
- Focused Vitest 60/60; full serial 178/178 files, 1698 tests passed, 1 skipped, 168.58s. TypeScript, Vite, bundle gate PASS. Source unchanged during full unit/build; afterward one QA-only focus wait correction, exact preimage retained. Parser 29/29. git diff --check PASS (existing LF/CRLF warnings).
- Initial actual cutover 318 PASS. Intermediate repeat failed because activation was clicked while re-observation on focus was in progress; failure log retained. Harness now waits for staged status and enabled activation, without changing application or assertions. Two subsequent independent runs 318/318 each, byte-identical distributions.
- Final browser sequence exit 0: 318 + 318 + 17 privacy + 49 finish-save + 64 settings recovery + 67 generated worker shell + 189 full journal (3 real crashes) + 37 multitab + 42 dedup = 1101 checks. Seven typed reports passed and two independent gate markers checked; owned cleanup verified. Prior legacy-only stale-read counterexample remains open despite current multitab PASS.
- Distribution canonical inventory digest (SHA-256 of JSON.stringify sorted [{path,bytes,sha256}]): ordinary dist 96 files, 36172664 bytes, 3c4631c02afb949dc636311652dbc5aa7f8a1f9c3b3e48e02802719367ceb557. Main index-DFKta0E1.js SHA-256 16cff96a9e50608f952ac1aa3fa2ebdfa149e07233f9451df433fbbc9ce1765c, 386461 bytes, gzip 119190, 22.2% smaller than original entry-only baseline. Camera chunk 154276. Existing Avatar3D size warning remains.
- Compiled cutover hmstij and A6Iuid each 86 files, 36102927 bytes, ed99c904a62206a5504636d330234b1adb12363656704aa5112982ec8e9184f5; re-read verified. Local shell 95 entries, 36118127 bytes, worker SHA-256 bb1bb2833268fb2555318ad65fd380391edadf496252d9c794100033f7c141d9. Production worker verified statically: 102 manifest entries, 82565469 cache bytes, worker SHA-256 7821c92ba99be95c9200fc2afb7fbbd379fa9dea601094a71a420ddb4dd0567d; production training worker registration/inference NOT RUN.
- No physical camera/phone, actual player data, APK, commit, push or deployment. No global historical-client revocation, authoritative recovery after V3 loss, pure legacy race fix, public-origin activation or full release acceptance claimed.

Next: safely fence a recoverable checkpoint against stale generations and missing-target resurrection. Preserve old records. No automatic owner migration.
Delta: real worker authority boundary; D: exact logs and artifact readback; Omega: local scoped PASS; Lambda: revise on drift or a counterexample.

## Evidence file inventory
Relative to .bodyforge-qa/bf102-offline-authority-20261201.

- batch-source.json | 1820 bytes | f29034ecb794bc497e3f4565fd5893609c152e1608615f905e709759a7653f1c
- batch-source-final.json | 1820 bytes | f010b7b5a2d4d7c730e6d884a42f6efbcd0d04b8ecf6351bbb5584e66aba81bc
- build-01.log | 9598 bytes | 774d46da85095cc823b478d32a58ced92083afa0d143d6c23fda83e72362d26d
- build-final.log | 9598 bytes | f0d724f50488310f7bcf34436b693e507ed4484e6b67a093119d241f6d6a7289
- bundle-01.log | 1436 bytes | 59e361847b065ea10c4901b9189d1746ac9e6c36a4b5d423ea38e1d5df6c1e1a
- bundle-final.log | 1436 bytes | 7bb5584f557e2df4253c763de2c8aabf4af53b1bbcd056f5a7ceb4ab2ac33b25
- cutover-manifest.json | 13489 bytes | 8adae806e8e44d7d5336ff97a1ed8e472884e3ee333fe325249e68eef868adf5
- dedup-regression.log | 7196 bytes | 0b92e07c01e86439109865d1ee392c1805fd310a8d5c2b14c28f1ed17edf3732
- dev-replay.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-replay.stdout.log | 160 bytes | acbb1d2b88761eae82091c70aac84f5754b4d4097a20fdfcd8e4358fec9dbb66
- dist-manifest.json | 15064 bytes | 8d5ccef375542586da09a56cc865e563287204be0b2b8444d23582dcae8f100a
- finish-save-final.log | 8466 bytes | 9e664bc761b8178999dbb9b51e31359b91447f5215c6e615a8d61a393fd841aa
- focused.log | 2102 bytes | 361ca3598eab234194ac4947d0f330dc281a4a89ffad96b531a76b7a6092eac2
- full-journal-final.log | 26290 bytes | 8507e453b2c92eb1ebbc4a6e153a4c61698ed3dda4220b53ca5f8adec56faa6a
- full-unit.log | 156954 bytes | 665102c7f3a8104ded7c1cc531f410c4d01a8332b642e6239822252668f32242
- intake-source.json | 102941 bytes | 4b81f1f4f6d2a77ae89bdf7c1b0a9ab003f2682f51e3eedb09ff43bc3b7bc129
- legacy-cutover-e2e.mjs.before | 36500 bytes | 7d9f6e5e5b000f53a819f0056e9760b08796d22662915d2067767e3baa136497
- legacy-cutover-e2e.mjs.before-focus-fix | 45469 bytes | fa47014c8674b6ea4d2e42f8f2518045c6e923a4e576059f68dcd7f06426920e
- offlineClient.test.ts.before | 14266 bytes | 0cdacb4094a36fda4df390970cc87bbf7ea37aed5774fb2b81c18bc960bdc5c3
- offlineClient.ts.before | 12953 bytes | d47ae3f1a226849be62e20566a99a41b8f760c133d4a96d9ce8154af236ab790
- offline-cutover-01.log | 4838 bytes | c2a8b1269984f4bc56051140d2aa5d829a49e40f9528f415a58188518d6b2d61
- offline-cutover-final.log | 4162 bytes | 2e420dc349e2ad764d8d26bfb4cda3908c7db19308c0e1eb77ae18676dc0aaa1
- offline-cutover-repeat.log | 4822 bytes | f444c43bf37884d8c0dd6d28b14c638cca2d646b5c4e384a4e9442dd6e591ff1
- offline-cutover-replay.log | 4822 bytes | e54a15ff17d8d2122201bae1d8ad7c236676b9fd579034317e7c4d7062926e09
- OfflineReadinessPanel.tsx.before | 12683 bytes | 00b7802eaba08eba84eed6a7d8b6b1ad84c0aa754078e48091a074d61fb0cf3f
- ordinary-multitab.log | 9636 bytes | dc407928cdcfed9ba39f14855b96297138578e7999de73e80f196c448626417e
- parser-01.log | 5848 bytes | a5100a4b020bb2e8ef9911f757f941f4d468aa602209d4c11107b75e146c0f6a
- parser-final.log | 5848 bytes | c512b6fd99f89cc3a85f56be7a1f97c3107ef5f912f8cff4ae2969df661df996
- preview01.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview01.stdout.log | 78 bytes | c46c43f1ca035559ae3800ad0d77cad6c0b0d6c1e2afd3611aedc35262d1b8a0
- preview-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-final.stdout.log | 78 bytes | 70df7015e3515311149fba42911ea0c717c7b0e3041e9c49fc2484b82ef0880e
- preview-replay.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-replay.stdout.log | 78 bytes | d772192f81523126294193b64cb078a7c2bff8fdf8a41bac226202093333e7f5
- privacy-final.log | 2592 bytes | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1
- release-gate-diagnostics.mjs.before | 18544 bytes | 7cb230c39eb46dde061baef33fb2be911cba45a907c620f7e3cc8b7508e23617
- release-gate-diagnostics.test.mjs.before | 27680 bytes | 2c47a45528300fa80bc7990fc044eb85da238f149a1ee551bcd8adb51f847c80
- settings-recovery-final.log | 11502 bytes | ebdcef1136ff68bc128ab88f2a44a651856deeffbff555aea019958dd9427a40
- source-after-harness-fix.json | 103120 bytes | 5656092f30da51e2e9342a8e018475f324f19bb8630cf4ff6e2f123168793bd4
- source-after-unit.json | 103120 bytes | bafb7ae03bc5d7388778262cb6eebf7872e8e3a91d40f510cec92fd84a6d7247
- source-before.json | 103120 bytes | bafb7ae03bc5d7388778262cb6eebf7872e8e3a91d40f510cec92fd84a6d7247
- typed-evidence.json | 1580 bytes | 8c83ba3f3a18a14c95aaa27ae3daf681188e0dcf5e53419cce9e92e4488977e8
- worker-shell-final.log | 6328 bytes | 0e5ec8e2c30771c042053d64b62df31b5aa72a2cdd19e990a02707c2ba221f56
