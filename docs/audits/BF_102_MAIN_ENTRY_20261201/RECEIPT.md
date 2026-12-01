# BF-102 — main entry authority gate — scoped verification receipt
Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_SCOPED; WORKSPACE_FREEZE_FAILED_CONCURRENT_QA; BF-102 OPEN.
Workspace: G:\github\BODYFORGE. HEAD before work: 3941ea8d8e2f90cd14290201d7a16056059f425a. The former E: path was unavailable. The replacement path matched all 563 prior source hashes at intake and the BODYFORGE VS Code window was observed.

## Implementation and decision
- Main entry selects legacy only in the absence of cutover evidence; opens only a previously activated, verified V3 authority on the supported compiled local origin; otherwise blocks. No automatic migration or fallback after an authority change.
- Explicit retry for initial unreadable storage without observed cutover evidence; lazy-entry error boundary; existing ordinary recovery retained. Transactional settings do not install the offline worker. Worker registration/controller observations and controllerchange are fenced.
- Worker observations/events exercised synthetically in the browser; this is not a real service-worker installation, historical cache replay, or proof against arbitrary old clients.
- ADR: ADR_MAIN_ENTRY.md. SHA-256 c15978f6855093ba53b65a2fbd53c0543539f72eda730536460128e7eeccf64f.
- Scope: 9 own files (5 modified, 4 new); exact 5 preimages and own postimage hashes recorded in batch-source.json. No owner profile modified, no commit/push/deploy/APK, no physical camera/phone, no automatic unregistration or storage deletion.

## Verification
- Final focused Vitest: 21 passed / 21. Release evidence parser: 29 passed / 29.
- Full unit test command: 176 files passed; 1681 tests passed, 1 skipped, 0 failed. 249.30 s. Unit command exit 0. Enclosing source-freeze check failed after four concurrent QA files changed; distinguish these outcomes.
- TypeScript, Vite build, bundle gate: PASS. Main entry index-WPOy99eN.js 384958 bytes (gzip 118571), SHA-256 825c732ac7d5c5ca07d6ca1547c383a268461b8d9a4755a951bd7255fe52d6ba. Entry-only reduction 22.5% vs recorded baseline 496761 bytes; not a whole-network measurement. Existing large Avatar3D chunk warning remains.
- Final browser sequence exit 0; all owned browser instances cleaned. Typed evidence validated from recorded logs: main-entry cutover 181, compiled pilot 251, finish-save 49, transaction candidate 824, legacy transfer 55, dedup recovery 42, ordinary multitab 37, settings recovery 64, resilience 73. Privacy 17 (separate gate). Earlier cutover 181 before retry enhancement; final 181 repeated after it. Archived previous ordinary entry probe 119 PASS under the earlier contract, not the current 181-check contract. The legacy multitab run passed; earlier legacy stale-read counterexample is not disproven.
- Source: final readback 567 files, zero drift against final manifest at observation; own nine postimages verified; git diff --check PASS (line-ending warnings).
- Concurrency: ForgeWorld.tsx and qa/hero-layout-e2e.mjs changed outside scope before final build (concurrent-source.json). During full unit run qa/import-preview-e2e.mjs, qa/interface-polish-e2e.mjs, qa/mobile-e2e.mjs, qa/tower20-e2e.mjs changed outside scope (concurrent-during-tests.json). All six preserved, not attributed to this patch. Whole workspace freeze failed; no runtime source change between rebased pre/post manifests. Rebased manifest SHA-256 3790044cccca1b921e8ca1bb39c066511a18550c3e7ca16844cee6f27f462fa6; post d160d02952cb9e2f2b0484bbe059fb203590658a5af06215f19b57b3b6f09a75. No clean full-workspace release claim.
- Artifact readback PASS: canonical digest is SHA-256 of JSON.stringify(sorted [{path,bytes,sha256}]).
  - dist: 93 files, 36158841 bytes, 744c9cce536930e76b5263da20060b49f9d809f7f8281bc3c8692f83e87d23dd.
  - previous-dist: 85 files, 36068991 bytes, 6b89190b2e1b2d0fca3bede354a12e843145df8348677151d670813b07a0a799.
  - compiled cutover wtgjtw, gyHdUn, kG2D4q: each 85 files, 36088550 bytes, 9b718945c97406a530dcc812e1f6f4a1259720d7785b36eb0b0a5f8816b2cd83.
  - compiled pilot e0pFJi: 85 files, 36097927 bytes, 6ad53b8dd81a3956aecf9dc4f7dcacae4177ac5de89b08551d278d8138a8f6d6.
  - No symlink, hardlink, empty file or case collision found in those distributions. Manifest and typed evidence files written to the evidence directory.

## Limits / next dependency
Production migration is not enabled. Supported V3 routing requires already activated matching authority and supported compiled local origin. Missing database recovery, joint loss of marker and database, actual cached-client/service-worker lifecycle and strict legacy retirement remain open. No guarantee about all historical clients; full journal-crash suite and full release suite not run. The owner profile was not opened or migrated. A subsequent frozen full release run is needed. Next: durable recoverability after loss of V3, cached-client fencing and controlled migration readiness. No release certification.

## Evidence inventory
Directory: .bodyforge-qa/bf102-main-entry-20261201. Archived previous-dist and separate compiled trees verified by the manifests above. Top-level evidence files below (zero-byte stderr logs are retained as such).

- batch-source.json | 2156 bytes | 8cabe7b77ce88cb147c12d16654d19f393873928cb8c76806cbb69dbdd337d12
- build-01.log | 9102 bytes | 31372c3898a6f1fcd15ed1ca3b041eae43bbe83adc8c2d576c3a8f9ea666c81c
- build-final.log | 9102 bytes | 0dec7474600f2517fcdc66b5a066e76f171c9ae9f3d2f1ce06b416b887d9b71a
- bundle-01.log | 1438 bytes | 402709e2ab3b41c0c02e0f85be62e68536ffd696d17bcab412a3330079e8a785
- bundle-final.log | 1438 bytes | d8765cbe53f3565ef3b5695497fda699384bdfd51942dec1f272df23063d2e09
- candidate-regression.log | 5682 bytes | 598bc8c39d51338448f4f4968f915b618df2943a30f11edf35c5985e95579dd8
- concurrent-during-tests.json | 1287 bytes | 17b71953aec34c00904862e09c5a4cca225b6afaf8f88394200d995fa9a4fade
- concurrent-source.json | 655 bytes | 12edc7e4013c2a11fd5e9f59fb38e4fa1d09787bf84181af4b7bda7cb2d76e25
- cutover-manifest.json | 13332 bytes | dbc7111b87363f86af5a3a3251799942592dccdc108c7e9454e1f892d34f8324
- dedup-regression.log | 7196 bytes | e6344cea88d995ebad07000d0a15e34fc33ad326322fbe3912138c142b4f0e7d
- dev-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-final.stdout.log | 292 bytes | 764a39ea1ed96131b4217849c731c891c7d73dcf2f84b0098001e380aff35cc1
- dist-manifest.json | 14580 bytes | f30fb659341c458e95237b18abe5288ca9241dab5bef4703ce1ae7004d2a7f46
- finish-save-final.log | 8514 bytes | 2d0dd57a98911b23c06829ac53ee1666c49bb74e96c69b2031ff783bd12d6b96
- focused.log | 1880 bytes | 0acc823c5eb72d6a5c9fe01b54c93d9dae5187b2e00aec38cf77e7972f679901
- focused-final.log | 1882 bytes | 27d944b44da47ee1244bcddc145e57e71c6366dae394359c611a7f20728507fc
- full-unit.log | 156206 bytes | 8c4be1344ec94cfe6e26992dfe356cfb90b3f2fc64d52e9ab28014a35379441f
- legacy-cutover-e2e.mjs.before | 24805 bytes | f1b148921520cd589513675d8a829a13b3c108c21b1db02135ad208abc565ad3
- main.tsx.before | 543 bytes | 04e8336c99bc85f2f528f799e7191be7da2726326cb0104e0c797ec1d8c92bdf
- main.tsx.before-retry | 746 bytes | 325cc1e1d3c3e579e0d3ff6210adc81b0d61f9fd0f7f86dd493d8c3fc898486c
- main-entry-e2e-01.log | 3494 bytes | 59e5b72e3a231c38afb45098b58d9bd2694cdfcf4e79f386efd370c9f0cd1ea1
- main-entry-e2e-final.log | 3478 bytes | 5f944bdbb94d515a1cbc71a67946b6138a458f9746393f2abaf38f83a5026355
- ordinary-multitab.log | 9636 bytes | 5e8f7b80e273500e338e8650275282e1a0982be926bc7c1fad6627cd7a714922
- parser.log | 5864 bytes | e5e83e3e3ddf17604cb1398e4de8e37eed59433339f4cd9583e82b843846686a
- parser-final.log | 5878 bytes | 3a20ec0d3ad67d3d601681eea143faa8b5f741c593167cafedcfc0f3b43ed39a
- pilot-manifest.json | 13347 bytes | d7b4c4ea645f92b0095d634b4aeb037dd5a1fd566b269e1d42687122953f0d34
- pilot-regression.log | 3766 bytes | efd484cef23d04c122dad3b28f10e2777ea82970f51ab02ab28160f99179e769
- preview01.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview01.stdout.log | 78 bytes | 5cb262d8740e0a15da4fde4f8d4b166ec8bb4ec1d2890251d752320862b0427d
- preview-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-final.stdout.log | 78 bytes | 88b1be805bdc91685d1d51f61d1f35082f742de76d31ba22367982955dcdd19e
- previous-main-probe.log | 3300 bytes | 73c0d92c0ff122233efce25fd7fe563af6e99215d51dfab1a45f9bebf56db0a8
- previous-main-probe.mjs | 24819 bytes | afa3c7fc2b6e970f588de5b9d00196215be688605a5c3d9e14b83fcca358d70f
- prior-preview.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- prior-preview.stdout.log | 78 bytes | a53f7dd311a49ae059ddb26e79e68fb066e8b6ef02c52d65323f84536e5ecc0f
- privacy-final.log | 2592 bytes | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1
- profileEntryGate.test.ts.before-retry | 3380 bytes | f756a77eb357fec08ac4e738df810b6b3beb7da4035c79f094be16cb782340f3
- profileEntryGate.ts.before-retry | 2917 bytes | 079e6b1cae841a9d699f81d907b640162f32f4c3478a2ca65a3579539d29b2dc
- ProfileEntryRoot.tsx.before-retry | 3727 bytes | dded685e35a46a0eca4c153e1b94c8df98e19db282c0a7ccdccb6016caddd3f6
- release-gate-diagnostics.mjs.before | 18191 bytes | 31d619cbd2b7b79fff1a3db0d6a4c89c08b8f947972c39cf9fb7b2bab75e27ee
- release-gate-diagnostics.mjs.before-retry | 18304 bytes | 6a424fb98cd302db6ae32a817c047072c9c39fe6dca918341699322d14a516df
- release-gate-diagnostics.test.mjs.before | 27389 bytes | f4bc91853dbb9c6683665568886f64d98af6468bf771458c9334ea87e14dcc4d
- release-gate-diagnostics.test.mjs.before-retry | 27496 bytes | a7a52f3e1003c81079e2f9689f762887fb92a541ae3ce52a9f9b95711b2e5ce3
- resilience-final.log | 9414 bytes | 7b1e60ab55ab25f2a32454804e66b103c6bd13430ac54d4bcebd04120fca9b21
- SettingsFaq.tsx.before | 9308 bytes | 17d59cf1fd012fb9e20f9c92882c306098106744ff714da863ed71cba34c024e
- settings-recovery-final.log | 11502 bytes | b3ca09124210b4f3ecdf2da2a7f5c0cc5f75c12c8a061883e1db942ff655af02
- source-after.json | 102026 bytes | d160d02952cb9e2f2b0484bbe059fb203590658a5af06215f19b57b3b6f09a75
- source-before.json | 102026 bytes | 3790044cccca1b921e8ca1bb39c066511a18550c3e7ca16844cee6f27f462fa6
- source-rebased-before.json | 102026 bytes | 3790044cccca1b921e8ca1bb39c066511a18550c3e7ca16844cee6f27f462fa6
- transfer-regression.log | 1090 bytes | 1d0190a50927107bf57e4dd180270c1d863a77ed88d05203dce675d1be5b8576
- typed-evidence.json | 2025 bytes | 4bbe587253be1d1c26b28bc9954cb2a509ec78e621c888a44bdf70af6f92b451
