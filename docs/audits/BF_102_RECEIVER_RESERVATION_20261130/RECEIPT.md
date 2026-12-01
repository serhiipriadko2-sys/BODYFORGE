# BF-102 receiver reservation — local verification receipt

Date: 2026-11-30
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SYNTHETIC / PRODUCTION_CUTOVER_BLOCKED
Workspace: E:/github/BODYFORGE
HEAD unchanged: 3941ea8d8e2f90cd14290201d7a16056059f425a

## Implementation and scope

11 scoped source/QA files modified, all exact preimages verified. Existing dirty work preserved. Ordinary production dist byte-for-byte identical to prior receipt. No new dependencies, ordinary entry route, economy, service worker, packaging, commit, push or deployment change.
Read-only exact offer; explicit absent-target reservation of complete logical rows and immutable nonplaying marker; independent durable readback; small canonical receiver receipt; source compares exact current snapshot against offer digest before seal CAS; source seal binds receiver token and revision; activation is CAS of exact reserved snapshot, changes only authority marker, increments existing receiver generation. File preview/cancel/re-export are read-only. Generic mutations, active/parked training, wrong origin, wrong token, changed source, malformed file and absent target block the relevant operation. Prior pre-reservation sealed evidence remains explicitly restorable for compatibility; new bound files cannot initialize an absent target.
ADR_RECEIVER_RESERVATION.md SHA256 7a9edf9d209af848d530565d5c043e3a898962add7fb46a9d40b5c75a3718d07.

## Verified gates

- Initial focused run: 50 pass, 1 fail (empty receipt returned generic reservation error, not expected reservation-required; operation already blocked). Fixed empty string boundary. Final focused 51/51; TypeScript PASS.
- Final serial Vitest 174 files, 1670 passed, 1 skipped, 0 failed, 156.44 s.
- Ordinary TypeScript/Vite build PASS; bundle PASS, entry 396965 B / gzip 122268 B, camera chunk 154276 B, 20.1% reduction from recorded baseline. Existing Avatar3D >500k warning and Git LF/CRLF warnings remain.
- Privacy 17/17; typed release parser 28/28.
- Actual compiled Chrome pilot 251/251 twice, five isolated origins. Receiver exact complete snapshot staged before source seal, no gameplay before activation, receipt re-export exact after reload, wrong target and tampered receipt refused, rehashed wrong token refused, cancellations no writes. 145 coins transfer, purchase 25, onward exact 120 coins and full history. Existing sources retained. New flags mandatory in release diagnostics; old shorter report rejected.
- Supplementary prior compiled pilot probe 269/269; verified all 85 files from prior artifact, served actual old entry transactional-pilot-CNG5y93I.js at same origins using CDP interception; blocked both reserved receiver and bound sealed source, no record changes. Probe local private QA evidence, not portable mandatory release gate.
- Transaction candidate 824/824, finish-save 49/49 (3 cases), legacy transfer 55/55, dedup recovery 42/42. All typed final browser reports accepted. Owned browser cleanup and preview/dev shutdown passed, process exit 0.
- git diff --check PASS; final before/after source manifests identical, post-browser 555 source files read back with zero drift. 11 exact preimages and all artifact inventories checked. Three independently generated pilot builds identical. Ordinary artifact inventory identical to prior iteration; no pilot activation markers.

## Integrity

Source final manifest file SHA256 aeaf7c3beb091c4ddd9e5891fcd0338244b566a4ae0bb2f0b597f0377bd7fe34
Source scope 555 files / 39861190 bytes.
Batch manifest file SHA256 bb39397fa880448dad77e5df57dc45b01281575e4986be2ce458bc5b1b19c2a3
Ordinary dist 85 files / 36068880 bytes.
Ordinary canonical inventory SHA256 627a7026a90d3a8f5db19efdd16fb8b8073d93579caf1d5e0141eb5cfdde6855
Ordinary manifest file SHA256 86ee3351490fd49ba2464003d8981282109ba8150344f5c6c77d4e58ca3fc19f
Main index-CWSVWLSg.js SHA256 7a6a5576c3eafca78c565d29c2d02c166b2d2dcda06604481de3e61f4ee2e816
Independent pilots .bodyforge-qa/compiled-pilot-bmeWhB, .bodyforge-qa/compiled-pilot-C72Bj2, .bodyforge-qa/compiled-pilot-fyACSp; each 85 files / 36095181 bytes.
Pilot canonical inventory SHA256 51c124a1b3e94106d3bfeb66995adf356091c49380dd7568e58386a6bdc5d3a8
Pilot manifest file SHA256 da84e95a3f4d96271546d9d2de3d19bcfa404a935bbedb62d5217db092ee940e
Prior pilot canonical inventory SHA256 7d1ca6ffb4997b5e7b56620700772f9637d15a26ebdb4dd1cfc11520d3286a2d

## Limitations and next dependency

No actual owner data, phone, physical camera, commit, push or deployment. Full release suite, full journal crash suite and ordinary legacy multitab not rerun this iteration. Prior ordinary legacy multitab failure remains open; production dist unchanged. Receiver receipt is a point-in-time proof under cooperating local client trust, not a signature, live lease, cross-browser global uniqueness or guarantee against deletion/eviction. If source changes after reservation, the old receiver stays inert; source can choose another empty origin. If reserved destination is lost after seal, new bound file cannot recreate it; source originals retained, safe recovery/retarget protocol unresolved. Pre-reservation evidence recovery path is deliberately compatible, not an adversarial anti-replay mechanism. Prior binary refusal proven only for the exact tested reserved and sealed states, not all historical clients or active-state protocol downgrade. Do not move real owner progress or switch ordinary routing.
Next engineering dependency: resolve legacy source retirement and production authority cutover with explicit recovery for loss of receiver and version fence. No claim of roadmap completion.

Delta: durable reservation before seal, exact activation.
D: local code, verified artifacts and typed browser evidence.
Omega: local synthetic scope only.
Lambda: reopen on integrity drift, lost receiver, stale writer, failed release gate or physical acceptance.

## Evidence inventory

Private QA folder: .bodyforge-qa/bf102-receiver-reservation-20261130/

- batch-source.json | 2949 bytes | bb39397fa880448dad77e5df57dc45b01281575e4986be2ce458bc5b1b19c2a3
- candidate-regression.log | 5678 bytes | f1ef4a0c0b348476ebf567a3055add0336489061fff3be0e0cd5be43ea9f55a0
- dedup-regression.log | 7196 bytes | 27ebda71bbdd573bb7fb2be4a797ed3df3d5ceb2943bfd92ee07462f075a803d
- dev-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-final.stdout.log | 160 bytes | ffb8286700da6a68a75d544bc65b6ce4b90720b596eacb977f8dde2371fd1e0c
- dist-manifest.json | 13295 bytes | 86ee3351490fd49ba2464003d8981282109ba8150344f5c6c77d4e58ca3fc19f
- finish-save-final.log | 8516 bytes | d86330f6a9f2bf131f27f34ffaa60e9fb5cc04f14c39a991f6f39ccf446b3282
- focused-01.log | 8960 bytes | adcfce89f74f52faf47ab9620f80b4767bdbbd8dfb537b4d75caf117b6704d5b
- focused-02.log | 2594 bytes | aeca6a01730aa112ef35c9ef8e2bc0f612d6a25396006475371e47d59fa73e50
- full-unit-serial.log | 155722 bytes | 9596df62aaab15ce6178922752c9aad020dbf31126833a735ecd26cbad8812b5
- HandoverPanel.tsx.before | 7793 bytes | 7355ced45f2efb030b0e17af1434c7e000a85d332112d19b7796effb8361c0bd
- ordinary-build-01.log | 7770 bytes | df50a46707622f9ebd77f257b1b17c88d181ee0e2d39149bf680fe23c2b316d6
- ordinary-build-final.log | 7774 bytes | c4dbcc78096aa9a64b41439a210fda135ddfa33c5e102cfbf828d2508f9de73c
- ordinary-bundle-01.log | 1438 bytes | 4b5ddbc1e2b07d9939fa1d96a1c8be324f528f51ee7895df22ed1025137b6e01
- ordinary-bundle-final.log | 1446 bytes | bc14636a4cd047d72a88429cb1634c51156f17e70abb43851d6f329360645682
- parser.log | 5620 bytes | c25eb9f66f95201a8ad1d994df5713bc9dd0abaef2ad7a72234542c4ac479b44
- parser-actual.log | 206 bytes | 19b6f116e2efd402fb4cf5a88e7ab19cd34a0921c45dbba2c2386f573297a41f
- pilot-initial-manifest.json | 13348 bytes | da84e95a3f4d96271546d9d2de3d19bcfa404a935bbedb62d5217db092ee940e
- pilot-manifest.json | 13348 bytes | da84e95a3f4d96271546d9d2de3d19bcfa404a935bbedb62d5217db092ee940e
- preview01.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview01.stdout.log | 78 bytes | f1bfc9370a704e63245ccbd4819ac60a2874cd49fc4eed821e1c94a6fa5ea75e
- preview-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-final.stdout.log | 78 bytes | 020a343d55a9dc60c2b733996d3016e12d040a4091d5fa732232103cc98a7bdf
- previous-pilot-probe.log | 4806 bytes | cea9b5d9f656dc3020c9cbfaa0103aefdb7893b73d62b2b0ce94d31b59fee52f
- previous-pilot-probe.mjs | 42104 bytes | 76f8a1b589f845b960375f224e8dbac5241d41ae3eef7197b4533dbeed02e54c
- privacy-final.log | 2592 bytes | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1
- profileAuthority.ts.before | 3793 bytes | bcf5ffdb8288e2f304a90fd5074028740f5c0ec17ec09c11f8cfe38b9e5e3e0b
- profileHandover.test.ts.before | 13902 bytes | 375a0e218a149672ede82612e1661194ddf7b3f866051c300e1788a4f5ec500d
- profileHandover.ts.before | 9627 bytes | 16cd9d4c6a09e6b40efc5d8104d81888bc7dafe5b1cf2ab4c5dd2e2fc123a703
- profileHandover.ts.before-empty-receipt | 18080 bytes | 7a6e56db7e8de5dcc215bea9ca42460e1210964a2983a40844ca2b2da0edc723
- profilePackedAdapter.ts.before | 7241 bytes | ac7a58f0a3025fc61d925591700d48b33425d3b835357d88f52a5f441f4f808b
- profilePilot.test.ts.before | 12700 bytes | dcdd5b2aef6c1ea0eb5bd32e3bfdf4b82091979853b37fdd505bd67b8f401deb
- profilePilot.ts.before | 11398 bytes | d0e6fff0fc52435218303ed703f86218b855437842c4291b427f70b19f9dcec9
- release-gate-diagnostics.mjs.before | 17366 bytes | 80c656c650b2d351c2525774864cdb0db1101f72b4f00b3a8c65463e194c196d
- release-gate-diagnostics.test.mjs.before | 25730 bytes | 556cbab62c194ac76a04c44bf1ee379299a9d4b50460a074f182dfc2a529eb1b
- reservation-e2e-01.log | 3766 bytes | 51c4201e74aaa31b045ad5127e758ecdb8c698f63bc5d6bc88a8626bb3bf51b8
- reservation-e2e-final.log | 3766 bytes | c988b062e17457baa998a9480f7333867006218c0d6c1685e0a1330f021bffd3
- source-after.json | 99879 bytes | aeaf7c3beb091c4ddd9e5891fcd0338244b566a4ae0bb2f0b597f0377bd7fe34
- source-before.json | 99879 bytes | aeaf7c3beb091c4ddd9e5891fcd0338244b566a4ae0bb2f0b597f0377bd7fe34
- transactional-pilot-e2e.mjs.before | 32482 bytes | e41f6213f1bc0d39cb2967b188b6fdb6be3cab52ff7c456c1798372b9e8129b7
- TransactionalPilotRoot.tsx.before | 9370 bytes | e7409d5e2366e543f4d3c02d18398b877c102db72de0aa3fd5faea1384d15a1b
- transfer-regression.log | 1090 bytes | 8e8e08b2fefcd0d57db2e95eb499361cd122ddbf84fe787e248d2d97507fbba1
- typed-candidate-regression.json | 206 bytes | d92efd32f04ddac26e110ed3cff47dd2df862a66c356d9c483dd3083bb746b43
- typed-dedup-regression.json | 228 bytes | 3e1c6c33988e4abbabc97f2893ce91aa2cf4b929b23884b3a0302d65611eb5fb
- typed-finish-save-final.json | 204 bytes | 6423a62711b97437fcc0f158d46d43a860f335feeacc2c9723be28b6f308cde0
- typed-previous-pilot-probe.json | 206 bytes | 11bbb29b14df7147e064a7fe41b23301ec686706e55430a2ca5065a3930cf016
- typed-reservation-e2e-final.json | 206 bytes | 19b6f116e2efd402fb4cf5a88e7ab19cd34a0921c45dbba2c2386f573297a41f
- typed-transfer-regression.json | 204 bytes | 3bd029ae5875be8510aaf8c80332e13c94998d993ce216f561f2803bb6295954
- types-01.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
