# BF-310: local V39 anatomy comparison

2026-12-10; branch base 29611284e030af5ad30e6179eabe55af873db167.
Status: local browser technical PASS; artistic acceptance and full game integration pending.

## Composition

Keep the original V28 chest position fields; do not activate the rejected Smooth Fan
chest geometry or the experimental deltoid correction. Compose the independently
tested original-chest normal candidate (c2919b6) and posterior shape relaxation
candidate (376b574). The latter replaces neither the rest mesh nor the entire
anatomy. It relaxes Z growth in three posterior zones, with approximate associated
normals; the previous separate posterior-normal candidate is not included.
Original lowerback, all other zones, X/Y position components and record layout
remain unchanged. The two input candidates have disjoint allowed byte slices.
The composer checks all input hashes, restores the allowed slices for an exact
whole-buffer comparison, and refuses an existing output.

Original BFZ4: dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27.
Chest candidate: db1fb7ea5d121b55e908c6510c5909f16ea23da3086250e987e78d007ffa4950.
Back candidate: 32d8a96cf8ccbb896e63dd3fb5ebd8f2f94fa7adc56bd25f484e1040fab40d7f.
Combined candidate: 4678824 bytes, SHA-256
b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d.
9459 chest normal records and 6540 back records differ from the original.
The combined file is local-only, not committed. All required V39 assets must
already be present in the checkout at their existing pinned local paths.

## Browser laboratory

Use two actual V39 figures, original weights, the same camera, presentation and
levels, and a single WebGL renderer with sequential matched rendering.
Controls: 3 builds, 15 zones plus all back and all body, levels 0..12, five
angles, torso/full body, skin/clay, studio/side light and shirt toggle.
No game profile/economy/storage is accessed. A single fixed candidate asset route
uses the existing loopback-only Vite allowlist, SHA-256 and length checks.
No production selection, paid growth-curve change, release flag or public asset.
The DEV-only optional loader parameter does not alter original pins.

## Local verification

- Original posterior geometry audit at 376b574: 1170 sampled paired states,
  zero new visible-body/garment overlap pairs, zero relative orientation
  reversals or declared collapse events, zero added gap on matched seams.
  Its CPU run: 819 states. Chest changes are normal-only, so composition does
  not introduce additional geometric changes. No full motion, containment,
  self-intersection or hidden skin guarantee.
- Browser: 20 matched scenarios, 99 checks; verified zero levels and unaffected
  zone fingerprints, changed back geometry, unchanged chest position fingerprints,
  valid rendered canvases, no game storage, pinned candidate response, blocked
  direct QA directory and forwarded request. Owned browser cleanup PASS.
- All 10 screenshots read back against their receipt byte sizes and SHA-256.
- TypeScript application build and Vite production build PASS. QA page separately
  typechecked with application-compatible options. 11 focused tests passed.
  Production JS scan found no candidate path or SHA marker; entry 388344 bytes,
  SHA-256 f2e5ac83526b63842129a13947e84390c5e16fb7011a08809b726fc9d31937e3,
  identical to the existing growth-review base entry. This does not imply all
  production output files are byte-identical.
- Local preview verified HTTP 200 on the comparison page and exact candidate
  asset bytes on 127.0.0.1:5263 at launch.
- Full unit-suite result not established at this checkpoint; no merge claimed.

## Artistic assessment and limits

In the actual V39 skin render the back is less angular, but some definition is
lost. Chest shape remains unchanged; corrected shading is subtle. For solid
build, rear torso with studio skin, above-8/255 changed pixels: level 1 0%,
level 6 1.033%, level 12 3.166%. Chest 12 front: .823%. These are raster
differences over the whole canvas, not perceptual or anatomical scores.
First-level visual improvement is not demonstrated. User A/B approval,
less aggressive posterior alternative, all-zone artistic review, current main
reconciliation, full game browser regression, physical devices, performance,
asset rights and production qualification remain pending. The loader base is
the growth-review branch, not a merge of every parallel PR.

References: posterior anatomy, https://www.ncbi.nlm.nih.gov/books/NBK518994/
and https://www.ncbi.nlm.nih.gov/books/NBK537216/; geometric smoothing,
https://docs.blender.org/manual/en/latest/modeling/modifiers/deform/smooth.html .

## Reproduce

From checkout, install compatible dependencies and provide pinned V39 local
review files. NEW_CANDIDATE must be nonexistent, at the exact local path
.bodyforge-qa/bf310-anatomy-browser/anatomy-candidate.bin.

    node qa/compose-regional-anatomy-review.mjs ORIGINAL CHEST BACK NEW_CANDIDATE
    npm.cmd run build
    npm.cmd test -- src/lib/regionalGrowthReview.test.ts src/lib/regionalGrowthLighting.test.ts src/lib/regionalStudioLaunch.test.ts
    node qa/regional-anatomy-review-e2e.mjs
    node node_modules/vite/bin/vite.js --mode regional --host 127.0.0.1 --port 5263 --strictPort

Open http://127.0.0.1:5263/qa/regional-anatomy-review.html .
Rollback: stop only the owned local review server or ignore the QA URL.
No save reset. Raw screenshot files, asset files and logs remain local.
