# BF-311 / V44: protected index-only scan LOD checkpoint

Date: 2026-12-10. Base b2f817a47b1b35a0ab490f38a18c40595f6639f8 (PR #86). Status: TESTED_LOCAL / PARTIAL BF-311. V44 is an isolated local diagnostic, NOT the game renderer, an approved head, physical-device qualification or production activation.

## Implementation

Use the meshoptimizer simplifier bundled with the pinned Three.js 0.186.1 addon, no new package. Preserve the full original vertex IDs, positions, normals, UVs and rig/color arrays required by the V41b neck bridge and V43 optical caps. Partition protected triangles out of the simplification input; copy them verbatim and lock their vertices. Authored guards include the neck/cut band, nonrigid skinning, eye region and bounded lower/front face region. Select among five initial numerical experiments: normal/UV weights 1.0, color weights 0.2, absolute objective error 0.0003 m, LockBorder. These are engineering choices, not owner-approved anatomical or artistic thresholds. The original full index remains available for A/B; no claim of reduced resident vertex/texture memory.

## Verification

| Check | Result |
|---|---|
| New standalone Node tests | 4/4 PASS (partition, exact order, bad indices, pin size/digest/traversal) |
| Full Vitest | 213/213 files, 2203 passed, 3 skipped, 0 failed, 227.53 s, exit 0 |
| TypeScript/Vite | exit 0; existing large Avatar3D chunk warning remains |
| Production boundary | 103 files scanned; zero review markers; entry 388344 bytes SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3; avatar 803584 bytes SHA-256 99c3126c01e65b50e3af6c86aad60675355b3f2f596f0f3adb4094957bf89ae7; HTML c0360ed884a2406df1ac39ff9bd73f35f3539eb948f60d3ae86be6af1cf1248b; all three hashes match previous BF-310/311 checkpoint |
| Pinned geometry | 56075 original vertices, 108849 -> 58461 triangles (-46.29165%); 30583 referenced vertices; original attributes retained |
| Protected geometry | 19065 unchanged triangles, 10156 locked vertices, 362 bridge edge references and 421 optical cap IDs preserved |
| Topology proxies | Same 183 open welded-position edges; 0 nonmanifold edges, 0 degenerate/duplicate triangles in both index sets |
| Independent sampled distance | Original vertices + face centroids -> reduced: 164924 samples, max 0.321754 mm, P95 0.105369 mm, RMS 0.047046 mm; reduced centroids -> original: 58461 samples, max 0.287375 mm, P95 0.093619 mm, RMS 0.041613 mm. Not a continuous Hausdorff bound |
| Deterministic output | Three independent generations produced identical 350766-byte u16 index SHA-256 c2a832c76e7df085dd1eb3e817d442f018d240ff328745870c3924df6e1d45bf |
| Chromium A/B | 50/50 checks, 41.82 s, exit 0, owned cleanup PASS remaining=0; four matched comparisons, nine screenshots; same scene camera and controls; renderer 179271 -> 128883 triangles (-28.11%); identical bridge/eye state, max measured bridge gap <0.000060 mm; no local/session save writes |
| Local access | New separate loopback preview 5260; ports 5251 and 5252 left untouched. Browser checks rejected query alias, cross-site, forwarded host, direct private directory. HTTP read-back for V44 and V39 PASS |

Auxiliary whole-canvas RGB difference computed from matching PNGs (includes background; not a perceptual quality score):

| View | Dimensions | Mean absolute channel difference (0-255) | Pixels with any channel >2 | Peak difference |
|---|---|---:|---:|---:|
| 01-front | 605x655 | 0.15037 | 1.6584% | 93 |
| 02-three-quarter | 605x655 | 0.18648 | 1.9423% | 103 |
| 03-max-growth-posed | 605x655 | 0.18498 | 1.8977% | 105 |
| 05-mobile-front | 364x488 | 0.12322 | 1.3494% | 66 |

Visual inspection of actual full/reduced front and reduced 3/4 screenshots: no obvious loss of silhouette or facial shape at these views; dark scan underchin and material seam remain. A full portrait/face rig, blinking and physical eye anatomy for scan candidate are still absent. The V39 runtime is unchanged.

## Reproduce

From a candidate checkout with existing V39 local pinned inputs, supply the existing local prototype root explicitly:

    node --test qa/regional-head-lod.test.mjs
    node qa/regional-head-lod.mjs --source-root <local .bodyforge-qa>
    node qa/regional-head-lod-e2e.mjs --source-root <local .bodyforge-qa>
    npm.cmd test -- --reporter=dot
    npm.cmd run build
    node qa/regional-head-lod-preview.mjs --source-root <local .bodyforge-qa>

Preview http://127.0.0.1:5260/v44-review. The browser test owns a distinct ephemeral port and disposable Chrome profile. All model bytes, generated scripts, index arrays, local receipts and screenshots remain ignored. No source scan or derivative is published. Source attribution: Body scan by Artec 3D https://www.artec3d.com/3d-models/body-scan ; archive CC BY 3.0 vs source page CC BY 4.0, distribution/likeness rights clearance remains pending.

| Working-copy source | Bytes | SHA-256 |
|---|---:|---|
| qa/regional-head-lod.mjs | 13338 | 3e18f073876918db4aa0a5d0435ba7f2ddca25b12e370406cc9e3310cda4fc93 |
| qa/regional-head-lod-preview.mjs | 7239 | c2a24a2d707c4874ca8175e9da6e8009de846ea9886814dcccd7875511e60179 |
| qa/regional-head-lod-e2e.mjs | 9099 | f3ee3c65b4c622a6d737e1cbadb3f71473a4478a6d073e4f290bb160c615ee94 |
| qa/regional-head-lod.test.mjs | 1883 | 96d63bdd87c351e83fc5d656e368aacc12acf5641c9c9e39e3481fd9843bdfd4 |

Local-only evidence directory .bodyforge-qa/bf311-head-lod-Qe8CB7:

| Generated local artifact | Bytes | SHA-256 |
|---|---:|---|
| receipt.json | 1398 | 4dfa27830fdc14dcac4f14add6192140310013b0533ff2e820843e2654a54840 |
| preview-receipt.json | 589 | be12322d615ca3b4460f0bd45911b2aaf510a1eec2194a162d5c43ba06677b9a |
| browser-receipt.json | 11166 | f0dc8be70fddf9eed36f1d65fd6af1a80e5108fa6f72147da0ec913dc6a008ef |
| pixel-diff.json | 1279 | f6e5a64121da7a8ded6ca3be69e7b47e96b7373ff63002b43de4edf43e3b7370 |
| head-lod.u16 | 350766 | c2a832c76e7df085dd1eb3e817d442f018d240ff328745870c3924df6e1d45bf |
| preview.mjs | 38835 | a531db13d2e610ddb1a6732012e04b6b96961640749c3fac7eeff99272658eb8 |
| PREVIEW.html | 5712 | ba247aafb07ddb1390e6f3a97fc97767de5f71a38a0598d157deb605ef4e4450 |
| 01-front-full.png | 233424 | f37d180ee34e2204ba149ff296babbcdaf219c5ba09e9230aa67c03c49f8db00 |
| 01-front-reduced.png | 232824 | c3b205674e33bb6b233d019b94b351aa0f073b4e20fecd96535addc6c5f8597c |
| 02-three-quarter-full.png | 240310 | 5a86cf7f12f560fa77d90e8d8ef1f8ca71ba2ddbbdd7d9e65e4e34abb598594b |
| 02-three-quarter-reduced.png | 240007 | 62af83097db111eae17cc569d68e1e07baae8ad674f79563089280a364e5302d |
| 03-max-growth-posed-full.png | 238696 | c05b49646334e2eb8b3c13df0f80c7cc2354086101fbb933459ad773c107d1de |
| 03-max-growth-posed-reduced.png | 238478 | 62c8fb2ce6bd34203ebab3c29c3168f69bc71d96f8d1f3db430f2fd4c99d16de |
| 04-original-v39.png | 205732 | d5b0f2975da9faf3956d0d38956b74aa6152dc8422c4299aa94bd92ee23e6609 |
| 05-mobile-front-full.png | 112507 | 874ee700f77eafa68155a2973a4efe099cf91f31a99c0d8588800d8c05509972 |
| 05-mobile-front-reduced.png | 112465 | 87c6c1ff95494e9285ec5cd7d6a240460b33058b641173eac9d4458028b6ee7e |

## Remaining gates and rollback

Full-resolution embedded scan PNG is 4057x4082, 15015403 bytes; theoretical RGBA mip-chain cost about 84.23 MiB, not measured GPU memory. Texture memory, baked lighting under chin, matching head/neck materials, separate hair and complete face rig are next blockers. Evaluate calibrated albedo and mobile texture budget; physical-device profiling, owner visual acceptance and commercial distribution clearance remain separate.

PR #83/#85 red synthetic mobile, #84 red screen-content, #86 CI running at last check; no eligible clean non-draft merge observed. Main 36f6af1d3fad08297a06756ae32c52faba865ec5. Preserve parallel growth review and context-loss work, original owner checkout, and previous origin. Roll back by closing only the isolated 5260 server or toggling LOD off; no game-save schema change.

References: Three.js SimplifyModifier https://threejs.org/docs/pages/SimplifyModifier ; meshoptimizer JS API https://github.com/zeux/meshoptimizer/tree/master/js ; texture-memory estimate https://threejs.org/manual/pages/textures.html ; KTX2 https://threejs.org/docs/pages/KTX2Loader.html .

Delta: protected index-only V44 candidate and reproducible local A/B. Trace: exact source hashes, generated bytes, tests above. Confidence: local functional and geometric sample proof. Revisit: full visual/rights/physical-device/CI gates.
