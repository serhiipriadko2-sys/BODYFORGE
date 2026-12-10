# BF-310: regional growth and lighting review

Date: 2026-12-10. Base: ea2b8de5842a561b148445bef74790ad27d776c3 (PR #84).
Status: LOCAL TECHNICAL CHECKPOINT / VISUAL QUALIFICATION FAIL. Not a release or art approval.

## Implementation
- Local review page: compare original V39 with the experimental early-growth profile, using identical camera and lighting in each pair. The experimental volume and relief weights both use u=t+0.6*t*(1-t), t=level/12. The endpoints and other muscle channels remain unchanged. No paid-level or economy change.
- Optional localhost DEV-only game URL flag avatarGrowthLight=side. Only active in the V39 studio torso/legs views. The same three existing lights and shadow resolution are retained. The ordinary route, portrait, full body and non-studio view retain the previous light rig.
- The laboratory supports the original skin and neutral clay material, studio and side light, and a close camera. The game flag changes only light, not the experimental growth weights.

## Results
- 14/14 focused Vitest checks (4 files); TypeScript/Vite and on-demand bundle PASS. Entry 388344 bytes, SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3, identical to the existing V39 review production entry. No local review markers found in production JS/CSS/HTML.
- Chromium game scenario --growth-light: 45/45, exit 0. Exact debit, independent muscle channels, reload, fail-closed missing assets and unchanged saved bytes/vertex proofs when changing light. Verified owned-browser cleanup. Two matched rear-view screenshots show a modest shading change, not a finished anatomical redesign.
- Chromium matrix --matrix: 91 cases, 463 technical assertions, exit 2 (visual gate FAIL). 31/45 first-level studio skin comparisons exceed the unchanged per-pixel threshold 8/255. 10 of the 14 below-threshold cases respond under side light; forearms (all builds) and full-build glutes remain below that threshold in skin mode. A nonzero pixel count is not evidence of human-perceptible or preferred quality. Do not equate these results with 41 art-approved states.
- Blender 5.2.0 LTS: 126 sampled states (three builds, three idle poses, scenario/profile combinations including lowerback level 1). Zero detected visible-body/garment triangle overlaps in both profiles. Positive/negative controls pass. Minimum unsigned sampled clearance: shirt 0.222601 mm, shorts 3.104269 mm. The small shirt margin, hidden geometry, full motions, self-intersection and physical devices remain unqualified.

## Reproduce
    npm.cmd test -- src/lib/regionalGrowthLighting.test.ts src/lib/avatarLighting.test.ts src/lib/regionalGrowthReview.test.ts src/lib/regionalStudioLaunch.test.ts
    npm.cmd run build
    npm.cmd run qa:bundle
    node qa/regional-growth-review-e2e.mjs --matrix
    node qa/regional-studio-launch-e2e.mjs --growth-light

The last two commands require the pinned local V39 assets (not committed). The matrix intentionally returns exit 2 if the primary studio criterion fails.

Blender measurement reused the independent script at commit 1f53d7aa43d1de682a3fccd21476efc10d901614 (scripts/verify-regional-posed-clearance-blender.py): change only the early relief weight to t after the early volume curve, add the lowerback1 isolated scenario, update expected state count to 126, label the curve, and omit scene export. Exact derived script and receipts remain local under ignored .bodyforge-qa:
- bf310-growth-relief-clearance.py, SHA-256 df4a7a42ee33a8788dc682ab7dcc153cafd7429952f2db74419707471fa80aec
- bf310-growth-relief-clearance-20261210165115/receipt.json, 79407 bytes, SHA-256 a390cec9fc0158332ae8989be511201b9d7561e4d07dc5470285dfaadeed2be6
- bf-growth-review-S9zJ8W/receipt.json, 63116 bytes, SHA-256 052407508b2a1e66ea845c1024376910ba28416c599642d00581210cbcf9b2d1
- bf-regional-entry-TrNNmV/receipt.json, 1665 bytes, SHA-256 cc6eff0572973448d4511455eccb7477c33bf793c8199f16adfd6ac4fc10078e

Local review addresses:
http://127.0.0.1:5252/qa/regional-growth-review.html
http://127.0.0.1:5252/?avatarGrowthLight=side

Parallel work: #85 atomic geometry, #86 gaze and posed audit. Their code is not replaced by this checkpoint. The visual branch must be reconciled with current dependencies before a merge candidate is considered. No actual user saves or source assets copied into Git. No full test suite, cloud CI, final visual acceptance, mobile device performance, rights clearance or production activation claimed.

References: Khronos glTF morph targets, https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html ; Three.js BufferGeometry, https://threejs.org/docs/pages/BufferGeometry.html .
Rollback: do not activate the optional review URL; use a reviewed revert of this isolated commit if needed. No reset of player data.
