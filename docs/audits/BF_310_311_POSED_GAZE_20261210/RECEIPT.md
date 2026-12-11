# BF-310/311: posed regional geometry and V39 gaze checkpoint

Date: 2026-12-10. Base c1e83c9e0757cc84c2f897efc6d1e6db3c2cb441 (PR #85). Local visual candidate only. Status: TESTED_LOCAL / PARTIAL BF-310, BF-311 and BF-313. Not an approved art, physical-device, commercial-rights or production release.

## Implementation

Replace continuous sinusoidal eye-relative gaze in the local V39 renderer with deterministic fixation targets and softened 200 ms transitions in a 12.8 s cycle. Preserve the existing head, breath, lean, blink, gaze convergence and audited globe angle limits; reduce requested gaze amplitude to at most 70% of the existing +/-6 degree envelope. These are authored idle parameters, not a physiological model or owner-approved artistic threshold. Only V39 DEV uses the new track. No new texture/model/rig, dependency, economy, schema, user save or production activation. Reduced-motion/hidden lifecycle uses the existing reset path.

## Verification

| Check | Result |
|---|---|
| RED / GREEN | Old gaze alias 4/5 new tests failed as expected; new sampler 5/5 PASS; 22 focused checks in five files PASS |
| Full Vitest | 213/213 files, 2203 passed, 3 skipped, 0 failed, 199.78 s, exit 0 |
| TypeScript/Vite | exit 0; existing large Avatar3D chunk warning remains |
| Production boundary | 103 files scanned; zero review/gaze markers; entry 388344 bytes (budget 397408), SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3; Avatar3D 803584 bytes; HTML c0360ed884a2406df1ac39ff9bd73f35f3539eb948f60d3ae86be6af1cf1248b |
| Real skeleton | 3 builds x 8 times x 7 growth profiles = 168 states, 544 matched skin/torso pairs, zero skin-weight mismatches, max measured seam gap 0, 281568 sampled finite posed vertex coordinates, zero observed bone matrix drift from growth, exact sampled reset |
| Cloth crossing proxy | 18 states (3 builds x 3 times x 2 extreme growth profiles), no detected noncoplanar edge/triangle intersections between visible skin mesh and shirt/shorts; positive, separated and endpoint-contact controls passed |
| Actual ocular geometry | Two pinned globes, 1156 vertices total; 256 samples at 20 Hz, per-position/normal-attribute version increments 256 old vs 36 new (85.9375% fewer), exact neutral reset. Not measured GPU uploads, FPS or end-to-end speed |
| Owned Chromium | 34/34 checks, 50.53 s process time, exit 0; live V39 gaze holds and changes direction; reduced-motion resets, exact wallet remains unchanged, independent debit/reload and fail-closed missing asset retained. Cleanup PASS remaining=0 |
| Static screenshots | Four SHA-256 values match previous BF-310 snapshots; reduced-motion snapshots deliberately unchanged. No moving-face artistic acceptance claimed |
| Local server | HTTP read-back http://127.0.0.1:5251/ and new gaze module PASS; prior owner origin untouched |

## Reproduce

    npm.cmd test -- --reporter=default src/lib/regionalAvatarGaze.test.ts src/lib/regionalFoundationEyes.test.ts src/lib/regionalFoundationIdle.test.ts src/lib/regionalFoundationOptics.test.ts src/lib/avatarIdle.test.ts
    npm.cmd test -- --reporter=dot
    npm.cmd run build
    node qa/regional-posed-geometry.mjs
    node qa/regional-studio-launch-e2e.mjs

The last two commands need the existing pinned local assets under ignored .bodyforge-qa. The posed matrix loads actual GLTF geometry/skin transforms and raw V6/V28 fields, regularizes head weights, stubs textures only and excludes final face corrections. Its sampled positions and noncoplanar crossing predicate cannot exclude containment, coplanar overlap, sub-epsilon contacts, all self-intersections, all motions or clothing collisions. Eyes are tested with the actual donor globe rig; the Chromium receipt observes the native V39 path and reset, not a human preference judgment. No raw model, screenshot, profile or local receipt is published.

Local posed receipt: .bodyforge-qa/bf310-posed-v5Ssdu/receipt.json, 31710 bytes, SHA-256 e1857456db516a5773c83eb5815c69b7285feb63698b5cb0c7a631c33f704bbd.
Local browser receipt: .bodyforge-qa/bf-regional-entry-WT6vlq/receipt.json, 1234 bytes, SHA-256 0c573651f6fcba8f8c2f84b35c489dd8f6d42db66afa139295e7f9a2dd9db82c.

| Working-copy source | Bytes | SHA-256 |
|---|---:|---|
| src/components/Avatar3D.tsx | 82697 | 5de0d352b91c1cc86d0fd8111c9ecf1acacd0cf68fdca4a74e11014edc329281 |
| src/lib/regionalAvatarGaze.ts | 1316 | f81893b0c5ad945d727675e2d7a0e0cd68ce070a1630f184d8920a28c6bd12e4 |
| src/lib/regionalAvatarGaze.test.ts | 1917 | 074689d42927574e54151f0e23db37e6dab7a05714311e1a573744dc98d56d3b |
| qa/regional-studio-launch-e2e.mjs | 15713 | 41d0ee06cd05388998c6de7a9288b2b883694739464cbbdcfb3ba60d19ae8ef0 |
| qa/regional-posed-geometry.mjs | 13149 | 34cc0a6ba92ff1e9bca4bb3636a6acea7a8f4d6342b456f6b2e1d450472bcf94 |

| Local static screenshot | Bytes | SHA-256 |
|---|---:|---|
| 01-legacy-hero.png | 203806 | 0569dce6889cc1b8b8c481ce0bfd2ca2455747a914c8e10cc0990885bae11a66 |
| 02-v39-full.png | 199311 | 1d1fec5ad924c836737e7cf14f3a0a281cb07fd89b723ac5e4f60ccd90f8d2f4 |
| 03-v39-before.png | 201963 | 6bff80600f4ce9e0b18ab0ac6725b6ffc5e046383c9c2887ec321844a3eee65e |
| 04-v39-after.png | 205281 | a5b44367d4ee16d2c508e13b11e20b07ab862bb158bd26e2b01c9d073d4ea278 |

## Parallel work and remaining gates

Main read-back 36f6af1d3fad08297a06756ae32c52faba865ec5. PR #83/#85 synthetic-mobile exit 12 timeout, #84 synthetic-screen-content exit 16. No eligible clean non-draft merge candidate observed. Keep new patch stacked on #85; no force merge. Owner checkout and separate growth-comparison/context-loss worktrees preserved. BF-311 head/neck V40-V43 geometry and material/rights remain open; historical prototype reports explicitly deny full face rig/visual acceptance. Finish owner portrait review, broader collision and real-device validation before production promotion.

References: Three.js Mesh.getVertexPosition and SkinnedMesh docs https://threejs.org/docs/pages/Mesh.html ; eye movement review https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2021.733531/full ; natural gaze model https://pmc.ncbi.nlm.nih.gov/articles/PMC10188393/ .

Rollback: reviewed revert of this isolated commit; retain V1 zoneProgress, old origin and pinned assets. Delta: new eye-relative gaze track and reproducible posed audit. Trace: sources and receipts above. Confidence: local functional and bounded geometric proof. Revisit: CI, head integration, art/rights/physical-device gates.
