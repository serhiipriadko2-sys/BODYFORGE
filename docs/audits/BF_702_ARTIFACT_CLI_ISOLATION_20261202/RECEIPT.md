# BF-702 artifact CLI isolation and regression — 2026-12-02

Status: IMPLEMENTED_LOCAL / VERIFIED_SCOPED. Combined release remains separate.

## Defect and implemented fix

Vite config bundling imported the artifact verifier and preserved the original module URL. When the CLI itself invoked build, argv-based entry detection executed the CLI again inside the bundled configuration. The owned recursive run was cancelled; no player profile or existing root dist was touched. Pure verification moved to qa/release-artifact-core.mjs; the existing command and named exports remain in qa/release-artifact-boundary.mjs. The offline worker imports the pure core. No public allowlist, path/hash rules, release thresholds, reward policy or build permissions changed.

The new negative-control config probe reproduced the old CLI usage failure without triggering recursive build. Initial scoped suite 30/30 passed. New permanent real Vite fixture verifies successful CLI --build, exact public and output bytes, one generated entry, and refusal to overwrite existing dist. Fixture is synthetic and disposable, has no application data or network dependencies. Integrated suite 31/31 passed with actual working-copy files. Original patch and subsequent test edit read back, rollback copies verified.

## Integrated observations and limits

Other session combined-release-20261202-jdk captured a 636-path local source snapshot. All 619 files of the earlier private snapshot match that manifest. The combined run uses buildAndVerify, rather than the direct CLI entry, and passed artifact-unit, full unit, types, bundle, privacy and four-case synthetic-finish-save. It also passed compiled isolated pilot and same-origin cutover before this observation. The direct CLI was separately tested on the small fixture. These are bounded facts, not an overall green release receipt. The combined release was already running when the final test-only fixture was added; its snapshot does not contain that last regression test. Fresh integrated test evidence is separate.

The combined compiled distribution was independently inventoried while the other session owned it. No change to its files, browser, server, or QA process. Source lifecycle and remaining release gates not claimed. Physical-device / human-camera / Android / distribution qualification not claimed.

Prepared additional protected transactional arithmetic browser case and strict four-flag evidence parser: new parser test rejects old proof and candidate parser 45/45 passes. Candidates and private runner only; not installed in root, real browser not executed. No claim of actual V3 arithmetic acceptance. The independent combined release is still occupying the QA resource slot. No weakening of multitab or authority requirements.

External references: https://vite.dev/config/ ; https://nodejs.org/api/esm.html . No external write, commit, push, merge, activation, packaging or deployment.

## Evidence
- .bodyforge-qa/bf702-artifact-cli-isolation-20261202/patch.json | bytes=769 | sha256=2e378f9d1c03cbdb26bb155cc825d2308e210d68c4e3c2c2883a233b6b6d3d2b
- .bodyforge-qa/bf702-artifact-cli-isolation-20261202/red-probe.log | bytes=906 | sha256=3b30fb9bc1fb28fd6095929ee2a0dddbd1bb4a3a398f5435405f97567cfeef3f
- .bodyforge-qa/bf702-artifact-cli-isolation-20261202/green.log | bytes=5086 | sha256=c0f24a09011c2d330a396c23c852a19621af562377b8c4065b2db1f12bfa32d4
- .bodyforge-qa/bf702-artifact-cli-isolation-20261202/source.json | bytes=81935 | sha256=5cbd6db41cd333c4b99e12835018f76bafa6a20fb2f87c9fb9c0ad3220ccbfc5
- .bodyforge-qa/bf702-artifact-cli-isolation-20261202/status.txt | bytes=38 | sha256=b3582acdfb24bbbe3e1a1e655eb0a07944a8ea1f0e26a9cf9356c56e148dd7a7
- .bodyforge-qa/bf702-cli-fixture-20261202/patch.json | bytes=213 | sha256=cf69d165e22ba57c7dd9e19067e0ddbf897d4285a2ffd76cffea719001836f81
- .bodyforge-qa/bf702-cli-fixture-20261202/fixture-green.log | bytes=406 | sha256=9aec7f3af5bf43f2a4c08349a87245f58270dbd3a4a73e84fc427f969be41772
- .bodyforge-qa/bf702-cli-fixture-20261202/root-green.log | bytes=5280 | sha256=b9a2856d2d59bf4b1773cb1db2f6cfe0218adfeff83a8213d0d591ee6f55af7e
- .bodyforge-qa/bf702-cli-fixture-20261202/root-status.txt | bytes=19 | sha256=355c0c0aeb21e2a8e3ff2a27f268c15cb8520b89ef4338b6341c3a48dc37c0f5
- .bodyforge-qa/combined-release-20261202-jdk/source-freeze.json | bytes=99650 | sha256=10834a00d7b5f98225759d1313eef05d0fb3305bfbda282e04c362a6787c6a71
- .bodyforge-qa/combined-release-20261202-jdk/run-context.json | bytes=352 | sha256=a2e677704d98740f20a90260bcd9db51ef09c8cea4f4197b5f7742d4d8018790
- .bodyforge-qa/bf702-cli-fixture-20261202/combined-progress-observed.log | bytes=3211 | sha256=1806312a2079d7fb9b9e15ce0fa99a19e70e0aa1ba4dea5382a148edee653a96
- .bodyforge-qa/bf702-cli-fixture-20261202/combined-artifact-observed.json | bytes=12893 | sha256=2a81b7a1b040815e168c823c70993d035a4f33ea563f49df0aa6a01fc78c5a9e
- .bodyforge-qa/bf104-protected-arithmetic-20261202/patch.json | bytes=630 | sha256=12b7afc00d723afb2c7018982f8bdd6f36172f9d89a413d16fe671eb1720f134
- .bodyforge-qa/bf104-protected-arithmetic-20261202/red.log | bytes=11848 | sha256=2fdf8f43d2f86185d53d785396a9f7b4946432fb34f7df9f18dfd95f42a77d49
- .bodyforge-qa/bf104-protected-arithmetic-20261202/green.log | bytes=8824 | sha256=9c7c772599f11f5619a0550518461390fa90bd767a0b8dd99dd8e259033467af

## Product read-back
- qa/release-artifact-boundary.mjs | bytes=1294 | final=0ef20461a7c014303a32aeb7961be78be0c765dd8edcc1fb002074c24e289e99 | original=1ded5cf73c690b2b0bd7209e9e137467d4268e01306229b06a7b710249d65ffa
- qa/offline-worker-build.mjs | bytes=6855 | final=7a95adfe643b6361e7e5135d03c544a569a5673c59cb6efbc571101f7514dbbd | original=1d9c6c343b7833d14eb7aef255321ea93fc6d7f2c5464d191f869803f7e7f862
- qa/release-artifact-boundary.test.mjs | bytes=15861 | final=65f71c636944eabcbacaf98cc7cc5060c35c88350052a00f1354fd7bccbc42e4 | original=175c4b4341c7864a3f5c2b436771747767e103bf670b8e35c7b14d6a82df64c9
- qa/release-artifact-core.mjs | bytes=10648 | final=4bda049173fc1bd2424e433c00aaa70380722acbd7c3a833ccdea6782740cb17 | original=

Restore only if current hash still matches final; preserve all independent edits. Newly added core has no original file.

Observed completed gates: 40
resource-unit, artifact-unit, recovered-ui-shell-unit, offline-worker-build-unit, third-party-notices-unit, third-party-notices, owned-browser-unit, tower-fixture-unit, resilience-fixture-unit, native-policy-unit, native-policy, offline-runtime-unit, offline-model-unit, pose-egress-unit, offline-runtime-pins, field-metrics-unit, offline-worker-shell-browser, owned-browser-recovery, unit, types, bundle, athlete-glb, pwa-install, private-path-fixtures, privacy, synthetic-avatar-observers, pose-egress-browser, synthetic-screen-ownership, synthetic-screen-content, synthetic-backup-help, synthetic-tower, synthetic-finish-save, compiled-isolated-pilot, compiled-same-origin-cutover, synthetic-settings-recovery, synthetic-exercise-catalog, synthetic-camera-lifecycle, synthetic-camera-frame-zoom, synthetic-exercise-motion, synthetic-mobile
Distribution files: 97; bytes: 36264619
Entry: assets/index-CU7yGC3k.js; sha256: 326110cf26ad7ce9eb8b9e9308a283929d1323dbb3f915fe40e8802701f6f67e
