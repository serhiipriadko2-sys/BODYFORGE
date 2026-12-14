# BF-310: regional geometry integrity checkpoint

Date: 2026-12-10. Base: ea2b8de5842a561b148445bef74790ad27d776c3 (PR #84). Scope: local regional renderer only, stacked change. Status: TESTED_LOCAL / PARTIAL BF-310. Not owner art acceptance, device qualification, rights clearance or production release.

## Implementation

Prior live-buffer application could partially mutate geometry before a later invalid weight, invalid position or invalid normal was detected. Overlapping typed-array views could corrupt immutable rest input. Three initial regression tests reproduced the first three input-boundary failures. Stage all four mesh outputs in reusable scratch storage; validate weights, disjoint buffers, finite positions and normalized normals before synchronous multi-mesh publication. Recalculate bounding box if previously present and bounding sphere. No change to deformation fields, game economy, saves, geometry formulas, material or animation. The guarantee covers the synchronous deformation calculation and copy, not every possible renderer/GPU failure after publication.

## Verification

| Check | Result |
|---|---|
| Initial RED / focused GREEN | 3 reproduced failures; 17/17 targeted checks PASS including 7 runtime tests |
| Full Vitest | 212 files, 2198 passed, 3 skipped, 0 failed, 187.99s, exit 0 |
| TypeScript/Vite | exit 0; existing large Avatar3D chunk warning remains |
| Production boundary | 103 files checked, zero regional review markers or local asset paths; entry 388344 bytes, SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3, same as prior local checkpoint |
| Actual pinned geometry inputs | 61961 vertices, 78510 triangles; 585 isolated states, 540 increasing aggregate displacement transitions, 21 combined max-level states, 3 reset states, 4848 byte-exact direct/staged position/normal comparisons |
| Geometry proxies | 0 orientation-dot reversals, 0 area collapses below 1% of non-tiny baseline, 0 excluded tiny baseline triangles; min area ratio 0.4655899409475495; max unit normal error 4.863112690323135e-8 |
| Seam/head proxy | 544 coincident skin/torso pairs, 329664 observations, measured max gap 0; no motion above y=1.48m exceeding 1e-7m |
| Cost | 1487064 additional scratch bytes per loaded figure; matrix 7185ms on this PC, not per-frame latency or mobile benchmark |
| Chromium | 32/32 checks, exact debit/read-back/reload, missing asset blocks purchases, owned cleanup PASS remaining=0; four screenshot hashes identical to BF-308/309 run |

## Reproduce

    npm.cmd test -- --reporter=default src/lib/zoneMorphRuntime.test.ts src/lib/regionalStudioLaunch.test.ts src/lib/muscleZones.test.ts
    npm.cmd test -- --reporter=dot
    npm.cmd run build
    node qa/regional-geometry-matrix.mjs
    node qa/regional-studio-launch-e2e.mjs

The last two commands require the pinned local assets under ignored .bodyforge-qa. The matrix reads raw pinned V6 rest geometry and V28 paid fields used by V39, before skeletal pose and final facial corrections. Its monotonic metric is RMS displacement, not cross-sectional muscle volume; triangle orientation is a relative normal-dot proxy, not a proof of global self-intersection absence. It cannot certify cloth collision, anatomical correctness, final rig, tangents, visible quality or real-phone frame time. No raw local models or screenshots are committed.

Local matrix receipt: .bodyforge-qa/bf310-geometry-DmG2RL/receipt.json, 117200 bytes, SHA-256 9fa43d2e1133d0a9ebb5edac89fdcd3a87cd84dfa3af95247991f971d05b756c.

| Source | Bytes | SHA-256 |
|---|---:|---|
| src/lib/avatarZoneFoundation.ts | 14464 | e011a02c1ed2dee48b530dd0bfe8b19664a9ffc3a85802a1bbdb6af5521a46f4 |
| src/lib/zoneMorphRuntime.ts | 8499 | dcc0e94fd39cae4d679cd9316dabe1dacd340375b5ffb3f890d8f2558ecd1c01 |
| src/lib/zoneMorphRuntime.test.ts | 4776 | 05a353c0c2a6f2b091ee3595747d799909f436b7f94d05f6cdaa2738381de7bd |
| qa/regional-geometry-matrix.mjs | 10074 | 55652c50e3efb62b9e6765c2286364c8a1a228c7af7c04052d2f34a291e5beea |

Local screenshots (same synthetic profile; no owner data; exact match to previous four captures, not a new art review):

| Screenshot | Bytes | SHA-256 |
|---|---:|---|
| 01-legacy-hero.png | 203806 | 0569dce6889cc1b8b8c481ce0bfd2ca2455747a914c8e10cc0990885bae11a66 |
| 02-v39-full.png | 199311 | 1d1fec5ad924c836737e7cf14f3a0a281cb07fd89b723ac5e4f60ccd90f8d2f4 |
| 03-v39-before.png | 201963 | 6bff80600f4ce9e0b18ab0ac6725b6ffc5e046383c9c2887ec321844a3eee65e |
| 04-v39-after.png | 205281 | a5b44367d4ee16d2c508e13b11e20b07ab862bb158bd26e2b01c9d073d4ea278 |

## Remaining gates

BF-310 remains partial: posed geometry, body/garment collision, anatomical local cross-section and protected joint measurements, visual acceptance across builds and physical devices. BF-311 head/neck/eyes, BF-312 materials and BF-313 motion remain open. PR #83/#84 failed synthetic CI; do not merge on local evidence alone. Parallel renderer context-loss fix is separate; no changes to its files. Rollback via reviewed revert of this isolated commit, without resetting saves or owner workspace.

References: Khronos glTF 2.0 specification, morph targets/skinning: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html ; Three.js BufferGeometry bounds: https://threejs.org/docs/pages/BufferGeometry.html .
